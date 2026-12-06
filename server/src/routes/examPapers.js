import express from 'express';
import pool from '../config/database.js';
import { trimStringFields } from '../utils/trimHelper.js';
import { buildExamSheetPdf } from '../utils/examSheetPdf.js';
import { normalizeExamSheetKey, examSheetKeyAliases } from '../utils/examSheetPeriod.js';
import { authenticateToken } from '../middleware/auth.js';

const SOURCE_TYPES = ['교과서', '모의고사', '부교재', '자작', '외부지문', '기타'];

const router = express.Router();

// GET /api/exam-papers/schools - exam_papers.school 고유 목록
// 기본 시험지와 사용자가 저장한 시험지 학교를 모두 보여 준다.
router.get('/schools', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT DISTINCT school
      FROM exam_papers
      WHERE school IS NOT NULL AND TRIM(school) != ''
      ORDER BY school
    `);
    const rows = trimStringFields(result.rows);
    res.json({ schools: rows.map(row => row.school) });
  } catch (error) {
    console.error('Error fetching exam paper schools:', error);
    res.status(500).json({ error: '학교 목록 조회에 실패했습니다' });
  }
});

// GET /api/exam-papers/sheets?school= - 선택한 학교의 exam_sheet 고유 목록
router.get('/sheets', async (req, res) => {
  const { school } = req.query;

  if (!school || !String(school).trim()) {
    return res.status(400).json({ error: '학교를 선택해주세요' });
  }

  try {
    const result = await pool.query(`
      SELECT DISTINCT exam_sheet
      FROM exam_papers
      WHERE school = $1 AND exam_sheet IS NOT NULL AND TRIM(exam_sheet) != ''
      ORDER BY exam_sheet
    `, [String(school).trim()]);
    const rows = trimStringFields(result.rows);
    res.json({ examSheets: rows.map(row => row.exam_sheet) });
  } catch (error) {
    console.error('Error fetching exam sheets:', error);
    res.status(500).json({ error: '시험지 목록 조회에 실패했습니다' });
  }
});

function parseSources(sources) {
  if (Array.isArray(sources)) {
    return sources.map((source) => String(source).trim()).filter(Boolean);
  }
  const text = String(sources || '').trim();
  if (text.startsWith('[')) {
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) {
        return parsed.map((source) => String(source).trim()).filter(Boolean);
      }
    } catch {
      // 예전 쉼표 구분 문자열로 읽는다
    }
  }
  return text
    .split(',')
    .map((source) => source.trim())
    .filter(Boolean);
}

function pickRandom(items) {
  return items[Math.floor(Math.random() * items.length)];
}

// 문장 삽입 문제가 빈칸 유형으로 저장된 경우에도 삽입 칸에서 그 답을 찾는다.
const INSERTION_QUESTION = '%주어진 문장이 들어가기에 가장 적절한 곳%';
const INSERTION_ANSWER = '%[문장 삽입]%';

function questionTypeSql(questionType) {
  if (questionType === '삽입') {
    return `(
      question_type = $2
      OR (
        question_type = '빈칸'
        AND (question LIKE '${INSERTION_QUESTION}' OR answer LIKE '${INSERTION_ANSWER}')
      )
    )`;
  }
  if (questionType === '빈칸') {
    return `question_type = $2
      AND question NOT LIKE '${INSERTION_QUESTION}'
      AND answer NOT LIKE '${INSERTION_ANSWER}'`;
  }
  return 'question_type = $2';
}

function collectPaperScopes(papers) {
  const scopes = new Set();
  for (const paper of papers) {
    for (const source of parseSources(paper.sources)) scopes.add(source);
  }
  return [...scopes];
}

function aggregateTargetScopesByType(papers) {
  const textbook = new Set();
  const mockExams = new Set();
  const supplementary = new Set();

  for (const paper of papers) {
    const type = String(paper.source_type || '').trim();
    const sources = parseSources(paper.sources);
    let bucket = null;
    if (type === '교과서') bucket = textbook;
    else if (type === '모의고사') bucket = mockExams;
    else if (type === '부교재') bucket = supplementary;
    if (!bucket) continue;
    for (const source of sources) {
      const text = String(source).trim();
      if (text) bucket.add(text);
    }
  }

  return {
    textbook: [...textbook],
    mockExams: [...mockExams],
    supplementary: [...supplementary],
  };
}

// 기타 문항이 피해야 할 범위.
// 시험지에 있는 교과서는 그 책의 모든 단원을 뺀다.
// 시험지에 있는 부교재는 그 책만 뺀다. 시험범위에 부교재가 없으면 부교재 문항은 모두 연결할 수 있다.
// 모의고사는 시험지에 적힌 회차만 뺀다.
async function blockedScopesForOutside(papers) {
  const listed = collectPaperScopes(papers);
  const blocked = new Set(listed);
  if (listed.length === 0) return [];

  const textbookUnits = await pool.query(`
    SELECT DISTINCT btrim(t2.unit) AS scope
    FROM textbooks t1
    JOIN textbooks t2 ON t2.title = t1.title
    WHERE btrim(t1.unit) = ANY($1::text[])
       OR btrim(t1.title) = ANY($1::text[])
  `, [listed]);
  const supplementaryScopes = await pool.query(`
    SELECT DISTINCT btrim(s2.sub_scope) AS scope
    FROM supplementary_books s1
    JOIN supplementary_books s2 ON s2.book_name = s1.book_name
    WHERE btrim(s1.sub_scope) = ANY($1::text[])
       OR btrim(s1.book_name) = ANY($1::text[])
  `, [listed]);

  for (const row of [...textbookUnits.rows, ...supplementaryScopes.rows]) {
    const scope = String(row.scope || '').trim();
    if (scope) blocked.add(scope);
  }
  return [...blocked];
}

function chooseQuestion(candidates, usedQuestionIds) {
  const unused = candidates.filter((question) => !usedQuestionIds.has(question.id));
  const poolToPick = unused.length > 0 ? unused : candidates;
  if (poolToPick.length === 0) return null;
  const picked = pickRandom(poolToPick);
  usedQuestionIds.add(picked.id);
  return picked;
}

async function questionsForSlot(paper, scopeList, { outside }) {
  const scopeSql = outside
    ? `btrim(exam_scope) <> '' AND NOT (btrim(exam_scope) = ANY($1::text[]))`
    : 'exam_scope = ANY($1::text[])';
  const result = await pool.query(`
    SELECT id, exam_scope, question
    FROM exam_questions
    WHERE ${scopeSql}
      AND ${questionTypeSql(paper.question_type)}
      AND answer_format = $3
  `, [scopeList, paper.question_type, paper.answer_format]);
  return trimStringFields(result.rows);
}

// GET /api/exam-papers/build?school=&examSheet=
// order_no 1번부터 끝까지 문제를 고른다.
// 범위가 있으면 그 범위에서 고른다.
// 기타이면서 범위가 비어 있으면, 이 시험지의 교과서 책 전체와 지정된 모의고사 회차를 빼고 고른다.
// 시험범위에 부교재가 없으면 부교재 문항도 같은 유형이면 연결한다.
router.get('/build', async (req, res) => {
  const school = String(req.query.school || '').trim();
  const examSheet = normalizeExamSheetKey(req.query.examSheet);
  const examSheetKeys = examSheetKeyAliases(req.query.examSheet);

  if (!school || !examSheet) {
    return res.status(400).json({ error: '학교와 시험지를 선택해주세요' });
  }

  try {
    let papersResult = await pool.query(`
      SELECT order_no, composition_no, sources, source_type, question, answer_format, question_type, reference_exam_sheet
      FROM exam_papers
      WHERE paper_id IS NULL
        AND user_id IS NULL
        AND school = $1 AND exam_sheet = ANY($2::text[])
      ORDER BY order_no ASC
    `, [school, examSheetKeys]);

    if (papersResult.rows.length === 0) {
      papersResult = await pool.query(`
        SELECT order_no, composition_no, sources, source_type, question, answer_format, question_type, reference_exam_sheet
        FROM exam_papers
        WHERE school = $1 AND exam_sheet = ANY($2::text[])
          AND paper_id = (
            SELECT MAX(paper_id)
            FROM exam_papers
            WHERE school = $1 AND exam_sheet = ANY($2::text[]) AND paper_id IS NOT NULL
          )
        ORDER BY order_no ASC
      `, [school, examSheetKeys]);
    }

    const papers = trimStringFields(papersResult.rows);
    let referenceExamSheet = '';
    for (const paper of papers) {
      const ref = normalizeExamSheetKey(paper.reference_exam_sheet);
      if (ref) {
        referenceExamSheet = ref;
        break;
      }
    }
    const outsideScopes = await blockedScopesForOutside(papers);
    const usedQuestionIds = new Set();
    const items = [];

    for (const paper of papers) {
      const sources = parseSources(paper.sources);
      const outside = paper.source_type === '기타' && sources.length === 0;
      let picked = null;

      if (sources.length > 0 || outside) {
        const candidates = await questionsForSlot(
          paper,
          outside ? outsideScopes : sources,
          { outside }
        );
        picked = chooseQuestion(candidates, usedQuestionIds);
      }

      items.push({
        orderNo: paper.order_no,
        compositionNo: paper.composition_no,
        sources,
        sourceType: paper.source_type || null,
        questionType: paper.question_type,
        answerFormat: paper.answer_format,
        questionId: picked ? picked.id : null,
        examScope: picked ? picked.exam_scope : null,
        question: picked ? picked.question : null
      });
    }

    res.json({
      school,
      examSheet,
      referenceExamSheet: referenceExamSheet || null,
      targetScopes: aggregateTargetScopesByType(papers),
      items,
    });
  } catch (error) {
    console.error('Error building exam paper:', error);
    res.status(500).json({ error: '시험 문제를 만들지 못했습니다' });
  }
});

function questionIdsOf(items) {
  return [...new Set(
    items
      .map((item) => Number(item?.questionId))
      .filter((id) => Number.isInteger(id) && id > 0)
  )];
}

async function answersByQuestionId(items) {
  const ids = questionIdsOf(items);
  if (ids.length === 0) return new Map();

  const result = await pool.query(
    `SELECT id, answer FROM exam_questions WHERE id = ANY($1::int[])`,
    [ids]
  );
  const rows = trimStringFields(result.rows);
  return new Map(rows.map((row) => [Number(row.id), row.answer]));
}

// POST /api/exam-papers/pdf
// 화면 문항으로 시험지를 만들고, answer는 여기서만 읽어 맨 뒤 답지에 넣는다.
router.post('/pdf', async (req, res) => {
  const school = String(req.body?.school || '').trim();
  const examSheet = normalizeExamSheetKey(req.body?.examSheet);
  const referenceExamSheet = normalizeExamSheetKey(req.body?.referenceExamSheet);
  const items = req.body?.items;

  if (!school || !examSheet) {
    return res.status(400).json({ error: '학교와 시험지를 선택해주세요' });
  }
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: '받을 문항이 없습니다' });
  }
  if (items.length > 300) {
    return res.status(400).json({ error: '문항이 너무 많습니다' });
  }

  try {
    const answers = await answersByQuestionId(items);
    const pdfItems = items.map((item) => {
      const questionId = Number(item?.questionId);
      const answer = Number.isInteger(questionId) ? answers.get(questionId) : '';
      return {
        orderNo: item?.orderNo ?? '',
        compositionNo: item?.compositionNo ?? '',
        examScope: item?.examScope ?? '',
        questionType: item?.questionType ?? '',
        question: item?.question ?? '',
        answer: answer ?? ''
      };
    });
    const targetScopes = req.body?.targetScopes;
    const pdf = await buildExamSheetPdf({
      school,
      examSheet,
      referenceExamSheet: referenceExamSheet || null,
      targetScopes: targetScopes && typeof targetScopes === 'object' ? targetScopes : null,
      items: pdfItems,
    });
    const filename = `${school}_${examSheet}.pdf`.replace(/[\\/:*?"<>|]/g, '_');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="exam-sheet.pdf"; filename*=UTF-8''${encodeURIComponent(filename)}`
    );
    res.send(pdf);
  } catch (error) {
    console.error('Error creating exam sheet PDF:', error);
    const message = String(error?.message || '');
    const clientError = message.includes('글꼴') ? message : 'PDF를 만들지 못했습니다';
    res.status(500).json({ error: clientError });
  }
});

function modelSourceList(value) {
  if (!Array.isArray(value)) return null;
  const sources = value.map((source) => String(source ?? '').trim()).filter(Boolean);
  if (sources.length > 100) return null;
  if (sources.some((source) => source.length > 200)) return null;
  return sources;
}

const compositionKey = (value) => String(value || '').trim().replace(/[.。]\s*$/, '');

function sameSourceList(stored, incomingJson) {
  const normalize = (value) => {
    if (Array.isArray(value)) {
      return value.map((item) => String(item ?? '').trim()).filter(Boolean);
    }
    const text = String(value ?? '').trim();
    if (!text) return [];
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) {
        return parsed.map((item) => String(item ?? '').trim()).filter(Boolean);
      }
    } catch {
      // 예전 행은 출처를 쉼표로 이어 저장했다.
    }
    return text.split(',').map((item) => item.trim()).filter(Boolean);
  };
  const left = normalize(stored);
  const right = normalize(incomingJson);
  return left.length === right.length && left.every((item, index) => item === right[index]);
}

// POST /api/exam-papers/model
// exam_sheet = 예상 시험 시기, reference_exam_sheet = 기준 기출 시기.
// 학교·예상 시험지·사용자가 같으면 기존 paper_id에 유형·출처·기출 시기를 반영한다.
// 새 유형이 question_type_samples에 있을 때만 question_type을 바꾼다. 미분류는 기존 유형을 덮지 않는다.
// sources와 source_type은 분석 결과가 다르면 항상 고친다.
// 같은 시험지가 없으면 새 시험지id로 넣는다.
router.post('/model', authenticateToken, async (req, res) => {
  const school = String(req.body?.school || '').trim();
  const examSheet = normalizeExamSheetKey(req.body?.examSheet);
  const examSheetKeys = examSheetKeyAliases(req.body?.examSheet);
  const referenceExamSheet = normalizeExamSheetKey(req.body?.referenceExamSheet);
  const items = req.body?.items;
  const userId = Number(req.user?.id);

  if (!school || !examSheet) {
    return res.status(400).json({ error: '학교와 예상 시험지 시기를 선택해주세요' });
  }
  if (!referenceExamSheet) {
    return res.status(400).json({ error: '기준 기출 시험지 시기를 선택해주세요' });
  }
  if (school.length > 100 || examSheet.length > 200 || referenceExamSheet.length > 200) {
    return res.status(400).json({ error: '학교는 100자, 시험지는 200자 이하여야 합니다' });
  }
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: '저장할 문항이 없습니다' });
  }
  if (items.length > 300) {
    return res.status(400).json({ error: '문항이 너무 많습니다' });
  }
  if (!Number.isInteger(userId) || userId <= 0) {
    return res.status(403).json({ error: '사용자를 찾을 수 없습니다' });
  }

  const rows = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i] || {};
    const compositionNo = String(item.compositionNo ?? '').trim();
    const sourceType = String(item.sourceType ?? '').trim();
    const answerFormat = String(item.answerFormat ?? '').trim();
    const questionType = String(item.questionType ?? '').trim();
    const question = String(item.question ?? '').trim();
    const sources = modelSourceList(item.sources);
    const rowNum = i + 1;

    if (!compositionNo || compositionNo.length > 50) {
      return res.status(400).json({ error: `${rowNum}번 문항 번호가 없거나 너무 깁니다` });
    }
    if (!SOURCE_TYPES.includes(sourceType)) {
      return res.status(400).json({ error: `${rowNum}번 문항의 출처를 선택해주세요` });
    }
    if (!['객관식', '주관식'].includes(answerFormat)) {
      return res.status(400).json({ error: `${rowNum}번 문항의 객주를 알 수 없습니다` });
    }
    if (!questionType || questionType.length > 100) {
      return res.status(400).json({ error: `${rowNum}번 문항의 유형이 없거나 너무 깁니다` });
    }
    if (sources == null) {
      return res.status(400).json({ error: `${rowNum}번 문항의 시험범위가 올바르지 않습니다` });
    }
    rows.push({
      orderNo: rowNum,
      compositionNo,
      sourceType,
      sources: JSON.stringify(sources),
      question: question || null,
      answerFormat,
      questionType,
    });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [814201]);

    const existing = await client.query(
      `SELECT paper_id
       FROM exam_papers
       WHERE school = $1 AND exam_sheet = ANY($2::text[]) AND user_id = $3
         AND paper_id IS NOT NULL
       ORDER BY paper_id
       LIMIT 1`,
      [school, examSheetKeys, userId]
    );
    const existingPaperId = existing.rows[0]?.paper_id ?? null;

    if (existingPaperId != null) {
      const samples = await client.query(
        `SELECT DISTINCT question_type FROM question_type_samples`
      );
      const knownTypes = new Set(
        samples.rows.map((row) => String(row.question_type || '').trim()).filter(Boolean)
      );
      const current = await client.query(
        `SELECT id, composition_no, question_type, source_type, sources
         FROM exam_papers
         WHERE paper_id = $1 AND school = $2 AND exam_sheet = ANY($3::text[]) AND user_id = $4
         ORDER BY order_no, id`,
        [existingPaperId, school, examSheetKeys, userId]
      );
      const usedIds = new Set();
      let typeUpdated = 0;
      let sourceUpdated = 0;

      for (const row of rows) {
        const key = compositionKey(row.compositionNo);
        const match = current.rows.find((item) =>
          !usedIds.has(item.id) && compositionKey(item.composition_no) === key
        );
        if (!match) continue;
        usedIds.add(match.id);

        const sets = [];
        const params = [];
        const canUpdateType = knownTypes.has(row.questionType)
          && row.questionType !== '미분류'
          && match.question_type !== row.questionType;
        if (canUpdateType) {
          params.push(row.questionType);
          sets.push(`question_type = $${params.length}`);
          typeUpdated += 1;
        }
        const sourceTypeChanged = (match.source_type || '') !== row.sourceType;
        const sourcesChanged = !sameSourceList(match.sources, row.sources);
        if (sourceTypeChanged) {
          params.push(row.sourceType);
          sets.push(`source_type = $${params.length}`);
        }
        if (sourcesChanged) {
          params.push(row.sources);
          sets.push(`sources = $${params.length}`);
        }
        if (sourceTypeChanged || sourcesChanged) sourceUpdated += 1;
        if (sets.length === 0) continue;

        params.push(match.id);
        await client.query(
          `UPDATE exam_papers SET ${sets.join(', ')} WHERE id = $${params.length}`,
          params
        );
      }

      await client.query(
        `UPDATE exam_papers SET reference_exam_sheet = $1
         WHERE paper_id = $2 AND school = $3 AND user_id = $4`,
        [referenceExamSheet, existingPaperId, school, userId]
      );

      await client.query('COMMIT');
      res.json({
        success: true,
        paperId: existingPaperId,
        updated: true,
        itemCount: rows.length,
        typeUpdated,
        sourceUpdated,
      });
      return;
    }

    const paperId = (await client.query(
      `SELECT COALESCE(MAX(paper_id), 0) + 1 AS paper_id FROM exam_papers`
    )).rows[0].paper_id;

    for (const row of rows) {
      await client.query(
        `INSERT INTO exam_papers
           (school, exam_sheet, reference_exam_sheet, order_no, composition_no, sources, source_type, question, answer_format, question_type, paper_id, user_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [
          school,
          examSheet,
          referenceExamSheet,
          row.orderNo,
          row.compositionNo,
          row.sources,
          row.sourceType,
          row.question,
          row.answerFormat,
          row.questionType,
          paperId,
          userId,
        ]
      );
    }

    await client.query('COMMIT');
    res.json({
      success: true,
      paperId,
      updated: false,
      itemCount: rows.length,
      typeUpdated: 0,
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error saving exam paper model:', error);
    res.status(500).json({ error: '시험지모델을 저장하지 못했습니다' });
  } finally {
    client.release();
  }
});

export default router;
