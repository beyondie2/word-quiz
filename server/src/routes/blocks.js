import express from 'express';
import Anthropic from '@anthropic-ai/sdk';
import pool from '../config/database.js';
import { trimStringFields } from '../utils/trimHelper.js';
import { toKeyboardText } from '../utils/keyboardText.js';
import { resolveProgressScope, appendProgressUserFilter } from '../utils/progressViewer.js';

const router = express.Router();
const INTERPRET_MODEL = 'claude-opus-5-5';

let anthropicClient = null;
function getAnthropicClient() {
  if (!anthropicClient) anthropicClient = new Anthropic();
  return anthropicClient;
}

const blockJudgeSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    correct: {
      type: 'array',
      items: { type: 'boolean' },
    },
  },
  required: ['correct'],
};

const sentenceJudgeSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    correct: { type: 'boolean' },
  },
  required: ['correct'],
};

function cleanInterpretParts(value, limit) {
  if (!Array.isArray(value) || value.length === 0 || value.length > limit) return null;
  const parts = value.map((item) => String(item ?? '').trim());
  if (parts.some((part) => part.length > 500)) return null;
  return parts;
}

async function judgeInterpretation({ system, user, schema, maxTokens }) {
  if (!process.env.ANTHROPIC_API_KEY) {
    const error = new Error('서버에 ANTHROPIC_API_KEY가 설정되지 않았습니다');
    error.statusCode = 500;
    throw error;
  }

  let lastError = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const stream = getAnthropicClient().beta.messages.stream({
        model: INTERPRET_MODEL,
        max_tokens: maxTokens,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: {
          effort: 'low',
          format: { type: 'json_schema', schema },
        },
        system: [{ type: 'text', text: system }],
        messages: [{ role: 'user', content: user }],
      });
      const message = await stream.finalMessage();
      if (message.stop_reason === 'refusal') {
        const error = new Error('AI가 이 해석 판정을 거절했습니다');
        error.statusCode = 422;
        throw error;
      }
      if (message.stop_reason === 'max_tokens') {
        const error = new Error('해석 판정 결과가 잘렸습니다');
        error.statusCode = 422;
        throw error;
      }
      const textBlock = message.content.find((block) => block.type === 'text');
      if (!textBlock) {
        const error = new Error('해석 판정을 받지 못했습니다');
        error.statusCode = 502;
        throw error;
      }
      return JSON.parse(textBlock.text);
    } catch (error) {
      lastError = error;
      const status = error?.status;
      if (status === 429 || status === 529 || status === 503) {
        await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
        continue;
      }
      throw error;
    }
  }
  throw lastError;
}

function sendInterpretError(res, error) {
  if (error?.statusCode) return res.status(error.statusCode).json({ error: error.message });
  if (error instanceof Anthropic.AuthenticationError) {
    return res.status(500).json({ error: 'ANTHROPIC_API_KEY가 올바르지 않습니다' });
  }
  if (error instanceof Anthropic.RateLimitError) {
    return res.status(429).json({ error: '요청이 많습니다. 잠시 후 다시 시도해주세요' });
  }
  if (error instanceof Anthropic.APIError) {
    return res.status(502).json({ error: 'AI 서버 오류가 발생했습니다. 잠시 후 다시 시도해주세요' });
  }
  return res.status(500).json({ error: '해석 판정에 실패했습니다' });
}

// POST /api/blocks/interpret/blocks - 의미 블럭 해석 판정. korean_blocks는 쓰지 않는다.
router.post('/interpret/blocks', async (req, res) => {
  const englishBlocks = cleanInterpretParts(req.body?.englishBlocks, 30);
  const koreanBlocks = cleanInterpretParts(req.body?.koreanBlocks, 30);

  if (!englishBlocks || !koreanBlocks || englishBlocks.length !== koreanBlocks.length || englishBlocks.some((part) => !part)) {
    return res.status(400).json({ error: '블럭 개수가 맞지 않습니다' });
  }

  const numbered = englishBlocks
    .map((english, index) => `${index + 1}. 영어: ${english}\n   학생: ${koreanBlocks[index] || '(비어 있음)'}`)
    .join('\n');

  try {
    const result = await judgeInterpretation({
      maxTokens: 2048,
      schema: blockJudgeSchema,
      system: [
        '당신은 한국 고등학교 영어 수업의 의미 블럭 해석을 채점합니다.',
        '영어 문장을 슬래시로 나눈 각 블럭과, 같은 순서의 학생 한국어를 비교합니다.',
        '블럭 하나가 그 영어 구의 뜻을 담고 있으면 맞습니다.',
        '조사, 띄어쓰기, 띄엄띄엄한 말투, 완전한 문장이 아닌 구는 틀리지 않습니다.',
        '핵심 뜻이 빠지거나 다른 블럭의 뜻이거나 반대 뜻이거나 비어 있으면 틀립니다.',
        '앞뒤 블럭의 문맥으로 생략된 주어를 이해할 수는 있지만, 그 블럭 자체의 의미는 있어야 합니다.',
        '정답 번역은 만들지 말고, 블럭 순서대로 맞으면 true, 틀리면 false만 반환합니다.',
      ].join('\n'),
      user: `영어 블럭과 학생 해석:\n${numbered}`,
    });

    if (!Array.isArray(result?.correct) || result.correct.length !== englishBlocks.length) {
      return res.status(502).json({ error: '해석 판정을 받지 못했습니다' });
    }

    res.json({
      correct: result.correct.map((value, index) => Boolean(value) && koreanBlocks[index] !== ''),
    });
  } catch (error) {
    console.error('Error judging block interpretation:', error);
    sendInterpretError(res, error);
  }
});

// POST /api/blocks/interpret/sentence - 문장 해석 또는 요약 판정
router.post('/interpret/sentence', async (req, res) => {
  const english = String(req.body?.english ?? '').replace(/\//g, ' ').replace(/\s+/g, ' ').trim();
  const korean = String(req.body?.korean ?? '').trim();

  if (!english || english.length > 2000 || !korean || korean.length > 2000) {
    return res.status(400).json({ error: '문장 해석을 입력해 주세요' });
  }

  try {
    const result = await judgeInterpretation({
      maxTokens: 2048,
      schema: sentenceJudgeSchema,
      system: [
        '당신은 한국 고등학교 영어 수업의 문장 해석을 채점합니다.',
        '학생은 영어 문장을 자연스러운 한국어로 옮기거나, 문장이 길면 핵심만 짧게 요약할 수 있습니다.',
        '전체 뜻을 자연스럽게 옮겼거나, 빠뜨린 핵심 없이 짧게 요약했으면 맞습니다.',
        '말투, 조사, 띄어쓰기, 문장을 조금 줄인 것은 틀리지 않습니다.',
        '뜻이 반대이거나, 핵심이 빠지거나, 영어와 관계없는 글이면 틀립니다.',
        '정답 번역은 만들지 말고, 맞으면 true, 틀리면 false만 반환합니다.',
      ].join('\n'),
      user: `영어 문장:\n${english}\n\n학생의 해석 또는 요약:\n${korean}`,
    });

    if (typeof result?.correct !== 'boolean') {
      return res.status(502).json({ error: '해석 판정을 받지 못했습니다' });
    }

    res.json({ correct: result.correct });
  } catch (error) {
    console.error('Error judging sentence interpretation:', error);
    sendInterpretError(res, error);
  }
});

// POST /api/blocks/progress - 블럭영작 수행 기록 저장 (전체 문장 모드)
router.post('/progress', async (req, res) => {
  const { userId, blocksId, book, lesson, sentenceNumber, english, correctAnswer, wrongAnswer, isCorrect } = req.body;

  if (!userId) {
    return res.status(400).json({ error: '사용자 정보가 필요합니다' });
  }

  try {
    await pool.query(`
      INSERT INTO blocks_progress 
      (user_id, blocks_id, book, lesson, sentence_number, english, correct_answer, wrong_answer, phase, round, is_correct)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'full', $9, $10)
    `, [
      userId,
      blocksId || null,
      book || null,
      lesson || null,
      sentenceNumber ?? null,
      english || null,
      correctAnswer || null,
      isCorrect ? null : (wrongAnswer || null),
      1, // round
      !!isCorrect
    ]);

    res.json({ success: true });
  } catch (error) {
    console.error('Error saving blocks progress:', error);
    res.status(500).json({ error: '블럭영작 수행 기록 저장에 실패했습니다' });
  }
});

// GET /api/blocks/progress - 블럭영작 수행 기록 조회
router.get('/progress', async (req, res) => {
  const { requesterId, userId, date } = req.query;

  try {
    const scope = await resolveProgressScope(requesterId, userId);

    let query = `
      SELECT bp.id, bp.user_id, bp.blocks_id, bp.book, bp.lesson, bp.sentence_number,
             bp.english, bp.correct_answer, bp.wrong_answer, bp.phase, bp.round,
             bp.is_correct, bp.created_at, u.username
      FROM blocks_progress bp
      JOIN users u ON bp.user_id = u.id
      WHERE bp.phase = 'full'
    `;
    const params = [];
    let paramIndex = 1;

    const userFilter = appendProgressUserFilter(scope, 'bp.user_id', paramIndex);
    query += userFilter.sql;
    params.push(...userFilter.params);
    paramIndex = userFilter.nextIndex;

    if (date) {
      query += ` AND DATE(bp.created_at) = $${paramIndex}`;
      params.push(date);
      paramIndex++;
    }

    query += ' ORDER BY bp.created_at DESC LIMIT 500';

    const result = await pool.query(query, params);
    const records = trimStringFields(result.rows);

    const totalQuestions = records.length;
    const correctCount = records.filter(r => r.is_correct).length;
    const wrongCount = totalQuestions - correctCount;
    const accuracy = totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 100) : 0;

    res.json({
      records,
      stats: { totalQuestions, correctCount, wrongCount, accuracy }
    });
  } catch (error) {
    console.error('Error fetching blocks progress:', error);
    res.status(500).json({ error: '블럭영작 수행 기록 조회에 실패했습니다' });
  }
});

// GET /api/blocks - 블럭영작 문제 전체 목록 조회
router.get('/', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT id, book, lesson, sentence_number, english, korean_blocks, korean_full, created_at
      FROM blocks 
      ORDER BY book, lesson, sentence_number, id
    `);
    res.json({ blocks: trimStringFields(result.rows) });
  } catch (error) {
    console.error('Error fetching blocks:', error);
    res.status(500).json({ error: '블럭영작 목록 조회에 실패했습니다' });
  }
});

// GET /api/blocks/books - 책 목록 조회
router.get('/books', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT DISTINCT book 
      FROM blocks 
      WHERE book IS NOT NULL AND book != ''
      ORDER BY book
    `);
    const rows = trimStringFields(result.rows);
    res.json({ books: rows.map(row => row.book) });
  } catch (error) {
    console.error('Error fetching blockwriting books:', error);
    res.status(500).json({ error: '책 목록 조회에 실패했습니다' });
  }
});

// GET /api/blocks/lessons - 레슨 목록 조회
router.get('/lessons', async (req, res) => {
  const { book } = req.query;

  if (!book) {
    return res.status(400).json({ error: '책을 선택해주세요' });
  }

  try {
    const result = await pool.query(`
      SELECT DISTINCT lesson 
      FROM blocks 
      WHERE book = $1 AND lesson IS NOT NULL AND lesson != ''
      ORDER BY lesson
    `, [book]);
    const rows = trimStringFields(result.rows);
    res.json({ lessons: rows.map(row => row.lesson) });
  } catch (error) {
    console.error('Error fetching blockwriting lessons:', error);
    res.status(500).json({ error: '레슨 목록 조회에 실패했습니다' });
  }
});

// GET /api/blocks/sentence-numbers - 문장번호 목록 조회
router.get('/sentence-numbers', async (req, res) => {
  const { book, lesson } = req.query;

  if (!book || !lesson) {
    return res.status(400).json({ error: '책과 레슨을 선택해주세요' });
  }

  try {
    const result = await pool.query(`
      SELECT DISTINCT sentence_number 
      FROM blocks 
      WHERE book = $1 AND lesson = $2 AND sentence_number IS NOT NULL
      ORDER BY sentence_number
    `, [book, lesson]);
    const rows = trimStringFields(result.rows);
    res.json({ sentenceNumbers: rows.map(row => row.sentence_number) });
  } catch (error) {
    console.error('Error fetching sentence numbers:', error);
    res.status(500).json({ error: '문장번호 목록 조회에 실패했습니다' });
  }
});

// GET /api/blocks/questions - 문제 목록 조회
router.get('/questions', async (req, res) => {
  const { book, lesson, sentenceNumber } = req.query;

  try {
    let query = `
      SELECT id, book, lesson, sentence_number, english, korean_blocks, korean_full
      FROM blocks 
      WHERE 1=1
    `;
    const params = [];
    let paramIndex = 1;

    if (book) {
      query += ` AND book = $${paramIndex++}`;
      params.push(book);
    }

    if (lesson) {
      query += ` AND lesson = $${paramIndex++}`;
      params.push(lesson);
    }

    if (sentenceNumber) {
      query += ` AND sentence_number = $${paramIndex++}`;
      params.push(sentenceNumber);
    }

    query += ` ORDER BY sentence_number, id`;

    const result = await pool.query(query, params);
    res.json({ questions: trimStringFields(result.rows) });
  } catch (error) {
    console.error('Error fetching blockwriting questions:', error);
    res.status(500).json({ error: '문제 목록 조회에 실패했습니다' });
  }
});

// POST /api/blocks/upload - 엑셀 파일로 블럭영작 문제 업로드
router.post('/upload', async (req, res) => {
  const { data } = req.body;

  if (!data || !Array.isArray(data) || data.length === 0) {
    return res.status(400).json({ error: '업로드할 데이터가 없습니다' });
  }

  const client = await pool.connect();
  
  try {
    await client.query('BEGIN');
    
    let insertedCount = 0;
    let skippedCount = 0;

    for (const row of data) {
      const book = toKeyboardText(typeof row.book === 'string' ? row.book : (row.book ?? ''));
      const lesson = toKeyboardText(typeof row.lesson === 'string' ? row.lesson : (row.lesson ?? ''));
      const english = toKeyboardText(typeof row.english === 'string' ? row.english : (row.english ?? ''));
      const korean_blocks = toKeyboardText(typeof row.korean_blocks === 'string' ? row.korean_blocks : (row.korean_blocks ?? ''));
      const korean_full = toKeyboardText(typeof row.korean_full === 'string' ? row.korean_full : (row.korean_full ?? ''));
      const sentence_number = row.sentence_number;

      if (!english || !korean_blocks || !korean_full) {
        skippedCount++;
        continue;
      }

      await client.query(`
        INSERT INTO blocks (book, lesson, sentence_number, english, korean_blocks, korean_full)
        VALUES ($1, $2, $3, $4, $5, $6)
      `, [book || null, lesson || null, sentence_number || null, english, korean_blocks, korean_full]);
      
      insertedCount++;
    }

    await client.query('COMMIT');
    
    res.json({
      success: true,
      message: `${insertedCount}개의 블럭영작 문제가 추가되었습니다.${skippedCount > 0 ? ` (${skippedCount}개 건너뜀)` : ''}`,
      insertedCount,
      skippedCount
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error uploading blocks:', error);
    res.status(500).json({ error: '블럭영작 문제 업로드에 실패했습니다' });
  } finally {
    client.release();
  }
});

// DELETE /api/blocks/:id - 블럭영작 문제 삭제
router.delete('/:id', async (req, res) => {
  const { id } = req.params;

  try {
    const result = await pool.query('DELETE FROM blocks WHERE id = $1 RETURNING id', [id]);
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: '문제를 찾을 수 없습니다' });
    }

    res.json({ success: true, message: '블럭영작 문제가 삭제되었습니다' });
  } catch (error) {
    console.error('Error deleting block:', error);
    res.status(500).json({ error: '블럭영작 문제 삭제에 실패했습니다' });
  }
});

// DELETE /api/blocks - 블럭영작 문제 전체 삭제
router.delete('/', async (req, res) => {
  try {
    await pool.query('DELETE FROM blocks');
    res.json({ success: true, message: '모든 블럭영작 문제가 삭제되었습니다' });
  } catch (error) {
    console.error('Error deleting all blocks:', error);
    res.status(500).json({ error: '블럭영작 문제 전체 삭제에 실패했습니다' });
  }
});

export default router;
