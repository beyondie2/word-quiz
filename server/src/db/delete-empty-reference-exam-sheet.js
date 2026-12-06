import pool from '../config/database.js';

/** reference_exam_sheet 가 비어 있는 사용자 시험지모델만 삭제한다. 관리자 기출 틀(paper_id NULL)은 유지한다. */
async function run() {
  const client = await pool.connect();
  try {
    const preview = await client.query(`
      SELECT paper_id, user_id, school, exam_sheet, COUNT(*)::int AS row_count
      FROM exam_papers
      WHERE paper_id IS NOT NULL
        AND (reference_exam_sheet IS NULL OR BTRIM(reference_exam_sheet) = '')
      GROUP BY paper_id, user_id, school, exam_sheet
      ORDER BY paper_id
    `);
    if (preview.rows.length === 0) {
      console.log('삭제할 행이 없습니다.');
      return;
    }
    console.log('삭제 대상 시험지모델:');
    for (const row of preview.rows) {
      console.log(
        `  paper_id=${row.paper_id} user_id=${row.user_id} ${row.school} / ${row.exam_sheet} (${row.row_count}행)`
      );
    }

    await client.query('BEGIN');
    const result = await client.query(`
      DELETE FROM exam_papers
      WHERE paper_id IS NOT NULL
        AND (reference_exam_sheet IS NULL OR BTRIM(reference_exam_sheet) = '')
    `);
    await client.query('COMMIT');
    console.log(`완료: ${result.rowCount}행 삭제`);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});