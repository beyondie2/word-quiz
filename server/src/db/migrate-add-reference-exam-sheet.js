import pool from '../config/database.js';

async function migrate() {
  const client = await pool.connect();
  try {
    await client.query(`
      ALTER TABLE exam_papers
      ADD COLUMN IF NOT EXISTS reference_exam_sheet VARCHAR(200)
    `);
    await client.query(`
      COMMENT ON COLUMN exam_papers.reference_exam_sheet IS
      '기준이 되는 기출 시험지 시기 (예: 26년1학년2학기중간). 사용자 시험지모델만 채운다'
    `);
    console.log('reference_exam_sheet 열을 추가했습니다.');
  } finally {
    client.release();
    await pool.end();
  }
}

migrate().catch((error) => {
  console.error(error);
  process.exit(1);
});