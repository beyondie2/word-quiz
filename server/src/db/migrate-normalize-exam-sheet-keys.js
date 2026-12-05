import pool from '../config/database.js';
import { normalizeExamSheetKey } from '../utils/examSheetPeriod.js';

/** exam_papers.exam_sheet 를 {연도}년{학년}{학기}{중간|기말} 형식으로 맞춘다. */
async function migrate() {
  const client = await pool.connect();
  try {
    const result = await client.query(`
      SELECT DISTINCT exam_sheet
      FROM exam_papers
      WHERE exam_sheet ~ '^[0-9]{2}학년도[0-9]학년[0-9]학기(중간|기말)$'
    `);
    const legacySheets = result.rows.map((row) => row.exam_sheet);
    if (legacySheets.length === 0) {
      console.log('바꿀 학년도 표기 시험지가 없습니다.');
      return;
    }

    await client.query('BEGIN');
    let updated = 0;
    for (const legacy of legacySheets) {
      const next = normalizeExamSheetKey(legacy);
      if (!next || next === legacy) continue;
      const conflict = await client.query(
        `SELECT 1 FROM exam_papers WHERE exam_sheet = $1 LIMIT 1`,
        [next]
      );
      if (conflict.rows.length > 0) {
        console.warn(`건너뜀: ${legacy} → ${next} (이미 ${next} 데이터 있음)`);
        continue;
      }
      const update = await client.query(
        `UPDATE exam_papers SET exam_sheet = $1 WHERE exam_sheet = $2`,
        [next, legacy]
      );
      updated += update.rowCount;
      console.log(`${legacy} → ${next} (${update.rowCount}행)`);
    }
    await client.query('COMMIT');
    console.log(`완료: ${updated}행 갱신`);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

migrate().catch((error) => {
  console.error(error);
  process.exit(1);
});