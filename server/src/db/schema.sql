-- 영단어 외우기 앱 데이터베이스 스키마

-- Users 테이블: 사용자 정보
CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    username VARCHAR(100) NOT NULL UNIQUE,
    is_admin BOOLEAN DEFAULT FALSE,
    role VARCHAR(20) NOT NULL DEFAULT 'student', -- 신분: teacher(선생님), student(학생)
    teacher_id INTEGER,                          -- 학생의 담당 선생님 (users.id)
    teacher_email VARCHAR(255),                  -- 학생의 담당 선생님 이메일
    created_at TIMESTAMP DEFAULT NOW(),
    CONSTRAINT users_role_check CHECK (role IN ('teacher', 'student')),
    CONSTRAINT users_teacher_id_fkey FOREIGN KEY (teacher_id) REFERENCES users(id) ON DELETE SET NULL,
    CONSTRAINT users_teacher_only_for_student CHECK (role = 'student' OR teacher_id IS NULL),
    CONSTRAINT users_teacher_email_only_for_student CHECK (role = 'student' OR teacher_email IS NULL),
    CONSTRAINT users_teacher_not_self CHECK (teacher_id IS NULL OR teacher_id <> id)
);

-- Books 테이블: 단어장 정보
CREATE TABLE IF NOT EXISTS books (
    id SERIAL PRIMARY KEY,
    book_name VARCHAR(200) NOT NULL,
    unit VARCHAR(100) NOT NULL,
    english VARCHAR(500) NOT NULL,
    korean VARCHAR(500) NOT NULL,
    example TEXT,
    created_at TIMESTAMP DEFAULT NOW()
);

-- UserProgress 테이블: 사용자별 학습 기록
CREATE TABLE IF NOT EXISTS user_progress (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    book_name VARCHAR(200) NOT NULL,
    unit VARCHAR(100) NOT NULL,
    english VARCHAR(500) NOT NULL,
    korean VARCHAR(500) NOT NULL,
    wrong_answer VARCHAR(500),
    practice_mode VARCHAR(20) NOT NULL CHECK (practice_mode IN ('korean', 'english')),
    korean_answer_type VARCHAR(20) NOT NULL CHECK (korean_answer_type IN ('one', 'all')),
    round INTEGER DEFAULT 1,
    unit_review_count INTEGER DEFAULT 0,
    is_correct BOOLEAN NOT NULL,
    created_at TIMESTAMP DEFAULT NOW()
);

-- Grammar 테이블: 문법 문제 정보
CREATE TABLE IF NOT EXISTS grammar (
    id SERIAL PRIMARY KEY,
    category1 VARCHAR(200),          -- 분류1
    category2 VARCHAR(200),          -- 분류2
    level VARCHAR(100),              -- 수준
    image_file VARCHAR(500),         -- 이미지파일
    instruction TEXT,                -- 분류 내 전체 문항 지시 사항
    question TEXT,                   -- 단일 문항
    answer TEXT,                     -- 정답
    sentence1 TEXT,                  -- 문장1
    sentence2 TEXT,                  -- 문장2
    sentence3 TEXT,                  -- 문장3
    translation1 TEXT,               -- 해석1
    translation2 TEXT,               -- 해석2
    translation3 TEXT,               -- 해석3
    created_at TIMESTAMP DEFAULT NOW()
);

-- GrammarProgress 테이블: 사용자별 문법 학습 기록
CREATE TABLE IF NOT EXISTS grammar_progress (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    grammar_id INTEGER NOT NULL REFERENCES grammar(id) ON DELETE CASCADE,
    category1 VARCHAR(200),          -- 분류1
    category2 VARCHAR(200),          -- 분류2
    level VARCHAR(100),              -- 수준
    instruction TEXT,                -- 지시사항
    question TEXT,                   -- 문제
    correct_answer TEXT,             -- 정답
    wrong_answer TEXT,               -- 사용자가 입력한 오답
    round INTEGER DEFAULT 1,         -- 라운드
    is_correct BOOLEAN NOT NULL,     -- 정답 여부
    created_at TIMESTAMP DEFAULT NOW()
);

-- Blocks 테이블: 블럭영작 문제 정보
CREATE TABLE IF NOT EXISTS blocks (
    id SERIAL PRIMARY KEY,
    book VARCHAR(200),                    -- 교재명
    lesson VARCHAR(100),                  -- 레슨
    sentence_number INTEGER,              -- 문장 번호
    english TEXT NOT NULL,                -- 영어 문장
    korean_blocks TEXT NOT NULL,          -- 한글 블럭들 (쉼표로 구분)
    korean_full TEXT NOT NULL,            -- 한글 전체 문장
    created_at TIMESTAMP DEFAULT NOW()
);

-- BlocksProgress 테이블: 사용자별 블럭영작 학습 기록
CREATE TABLE IF NOT EXISTS blocks_progress (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    blocks_id INTEGER REFERENCES blocks(id) ON DELETE SET NULL,
    book VARCHAR(200),                    -- blocks.book
    lesson VARCHAR(100),                  -- blocks.lesson
    sentence_number INTEGER,              -- blocks.sentence_number
    english TEXT,                         -- blocks.english (정답)
    correct_answer TEXT,                  -- 정답 (단위 블럭 또는 전체 문장)
    wrong_answer TEXT,                    -- 사용자가 입력한 오답
    phase VARCHAR(20) DEFAULT 'block',    -- 'block'(단위 블럭) | 'full'(전체 문장)
    round INTEGER DEFAULT 1,
    is_correct BOOLEAN NOT NULL,
    created_at TIMESTAMP DEFAULT NOW()
);

-- ExamQuestions 테이블: 시험 문제 (범위, 유형, 객주, 문제, 해답)
CREATE TABLE IF NOT EXISTS exam_questions (
    id SERIAL PRIMARY KEY,
    exam_scope VARCHAR(200) NOT NULL,       -- 시험범위 (예: Lesson 2 The Future on Our Plates, 2024학년도 10월 고2 전국연합학력평가)
    question_type VARCHAR(100) NOT NULL,    -- 문제 유형 (예: 주제, 일치, 국어영작)
    answer_format VARCHAR(20) NOT NULL,     -- 객주: 객관식 | 주관식
    question TEXT NOT NULL,                 -- 문제
    answer TEXT NOT NULL,                   -- 해답 (정답과 해설)
    created_at TIMESTAMP DEFAULT NOW(),
    CONSTRAINT exam_questions_answer_format_check CHECK (answer_format IN ('객관식', '주관식'))
);

-- ExamPapers 테이블: 시험지 구성 (학교, 시험별시험지, 순서, 구성, 출처구분, 출처들, 문제, 객주, 유형)
CREATE TABLE IF NOT EXISTS exam_papers (
    id SERIAL PRIMARY KEY,
    school VARCHAR(100) NOT NULL,            -- 학교
    exam_sheet VARCHAR(200) NOT NULL,        -- 시험별시험지 (예: 26년2학년2학기중간)
    order_no INTEGER NOT NULL,               -- 순서번호
    composition_no VARCHAR(50) NOT NULL,     -- 구성번호 (숫자, 서답형, 단답형)
    sources TEXT NOT NULL,                   -- 출처들 (시험범위 이름, 쉼표로 구분)
    source_type VARCHAR(20),                 -- 출처 구분: 교과서 | 모의고사 | 부교재 | 자작 | 외부지문 | 기타
    question TEXT,                           -- 저장된 문제 본문. 시기별 시험지를 만들 때는 쓰지 않는다
    answer_format VARCHAR(20) NOT NULL,      -- 객주: 객관식 | 주관식
    question_type VARCHAR(100) NOT NULL,     -- 유형
    paper_id INTEGER,                        -- 사용자가 제작한 시험지 id. 같은 시험지의 문항은 같은 값을 가진다
    user_id INTEGER,                         -- 시험지를 만든 사용자. 기준 시험지는 비어 있다
    reference_exam_sheet VARCHAR(200),       -- 기준이 되는 기출 시험지 시기 (사용자 시험지모델)
    created_at TIMESTAMP DEFAULT NOW(),
    CONSTRAINT exam_papers_answer_format_check CHECK (answer_format IN ('객관식', '주관식')),
    CONSTRAINT exam_papers_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
    CONSTRAINT exam_papers_source_type_check CHECK (
        source_type IS NULL OR source_type IN ('교과서', '모의고사', '부교재', '자작', '외부지문', '기타')
    )
);

-- ExamPaperOwners 테이블: 사용자가 제작한 시험지의 소유자
-- paper_id는 exam_papers.paper_id와 같은 시험지 번호다. 문항마다 행이 나뉘어 있어 외래 키로 묶지 않는다.
CREATE TABLE IF NOT EXISTS exam_paper_owners (
    id SERIAL PRIMARY KEY,
    paper_id INTEGER NOT NULL,               -- 시험지id (exam_papers.paper_id)
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, -- 소유자
    created_at TIMESTAMP DEFAULT NOW(),
    CONSTRAINT exam_paper_owners_paper_id_positive CHECK (paper_id > 0),
    CONSTRAINT exam_paper_owners_paper_id_key UNIQUE (paper_id)
);

-- QuestionTypeSamples 테이블: 유형별 예시 문제 (업로드된 시험지의 문항 유형 분석에 사용)
CREATE TABLE IF NOT EXISTS question_type_samples (
    id SERIAL PRIMARY KEY,
    question_type VARCHAR(100) NOT NULL,     -- 유형 (예: 주제, 일치, 국어영작)
    question TEXT NOT NULL,                  -- 문제 (발문 + 지문 + 선택지)
    created_at TIMESTAMP DEFAULT NOW()
);

-- SpokenSentence 테이블: 말하기/문장 연습용 문장
CREATE TABLE IF NOT EXISTS spoken_sentence (
    id SERIAL PRIMARY KEY,
    book VARCHAR(200),
    section VARCHAR(100),
    unit VARCHAR(100),
    kor_sen TEXT,
    eng_sen TEXT,
    created_at TIMESTAMP DEFAULT NOW()
);

-- WebbookProgress 테이블: web book 페이지 사용자 수행 기록
CREATE TABLE IF NOT EXISTS webbook_progress (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    spoken_sentence_id INTEGER REFERENCES spoken_sentence(id) ON DELETE SET NULL,

    book VARCHAR(200) NOT NULL,
    section VARCHAR(100),
    unit VARCHAR(100) NOT NULL,

    kor_sen TEXT NOT NULL,
    eng_sen TEXT NOT NULL,
    correct_answer TEXT NOT NULL,
    user_answer TEXT,
    wrong_answer TEXT,
    wrong_attempts TEXT,

    is_correct BOOLEAN NOT NULL,
    sentence_index INTEGER,
    total_sentences INTEGER,
    attempt_number INTEGER DEFAULT 1,
    round INTEGER DEFAULT 1,
    elapsed_seconds INTEGER,

    created_at TIMESTAMP DEFAULT NOW()
);

-- Schools 테이블: 고등학교 목록
CREATE TABLE IF NOT EXISTS schools (
    id SERIAL PRIMARY KEY,
    sido VARCHAR(100) NOT NULL,              -- 시도
    sigungu VARCHAR(100) NOT NULL,           -- 시군구
    school_name VARCHAR(200) NOT NULL,       -- 학교명
    created_at TIMESTAMP DEFAULT NOW(),
    CONSTRAINT schools_sido_sigungu_school_name_key UNIQUE (sido, sigungu, school_name)
);

-- Textbooks 테이블: 교과서 제목과 단원
CREATE TABLE IF NOT EXISTS textbooks (
    id SERIAL PRIMARY KEY,
    title VARCHAR(200) NOT NULL,             -- 교과서 제목
    unit VARCHAR(100) NOT NULL,              -- 단원
    category VARCHAR(50) NOT NULL,           -- 공통영어, 심화영어 등
    created_at TIMESTAMP DEFAULT NOW(),
    CONSTRAINT textbooks_title_unit_key UNIQUE (title, unit)
);

-- MockExams 테이블: 모의고사 이름 목록
CREATE TABLE IF NOT EXISTS mock_exams (
    id SERIAL PRIMARY KEY,
    name VARCHAR(200) NOT NULL UNIQUE,       -- 모의고사 이름
    grade VARCHAR(10) NOT NULL,              -- 학년구분: 고1, 고2, 고3
    created_at TIMESTAMP DEFAULT NOW()
);

-- SupplementaryBooks 테이블: 부교재 책 이름과 하위범위
CREATE TABLE IF NOT EXISTS supplementary_books (
    id SERIAL PRIMARY KEY,
    book_name VARCHAR(200) NOT NULL,         -- 책 이름
    sub_scope VARCHAR(100) NOT NULL,         -- 하위범위 (1장, 2장 등)
    created_at TIMESTAMP DEFAULT NOW(),
    CONSTRAINT supplementary_books_book_name_sub_scope_key UNIQUE (book_name, sub_scope)
);

-- QuestionBank 테이블: 나누어 둔 지문 (출처 구분, 책 제목, 단원명, 지문)
CREATE TABLE IF NOT EXISTS question_bank (
    id SERIAL PRIMARY KEY,
    source_type VARCHAR(20) NOT NULL,        -- 출처 구분: 교과서 | 모의고사 | 부교재 | 자작 | 외부지문 | 기타
    title VARCHAR(200) NOT NULL,             -- 책 제목, 모의고사 이름, 부교재 이름
    unit_name VARCHAR(200) NOT NULL,         -- 단원명
    passage TEXT NOT NULL,                   -- 나누어진 지문 (모의고사 한 문제 정도의 텍스트)
    created_at TIMESTAMP DEFAULT NOW(),
    CONSTRAINT question_bank_source_type_check CHECK (
        source_type IN ('교과서', '모의고사', '부교재', '자작', '외부지문', '기타')
    )
);

-- 인덱스 생성
CREATE INDEX IF NOT EXISTS idx_question_bank_source ON question_bank(source_type, title, unit_name);
CREATE INDEX IF NOT EXISTS idx_exam_questions_exam_scope ON exam_questions(exam_scope);
CREATE INDEX IF NOT EXISTS idx_exam_questions_question_type ON exam_questions(question_type);
CREATE INDEX IF NOT EXISTS idx_exam_questions_answer_format ON exam_questions(answer_format);
CREATE INDEX IF NOT EXISTS idx_exam_papers_school_sheet ON exam_papers(school, exam_sheet);
ALTER TABLE exam_papers ADD COLUMN IF NOT EXISTS paper_id INTEGER;
ALTER TABLE exam_papers DROP CONSTRAINT IF EXISTS exam_papers_school_sheet_order_key;
CREATE UNIQUE INDEX IF NOT EXISTS exam_papers_template_order_key
  ON exam_papers (school, exam_sheet, order_no)
  WHERE paper_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS exam_papers_user_paper_order_key
  ON exam_papers (paper_id, order_no)
  WHERE paper_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_exam_papers_paper_id ON exam_papers(paper_id);
CREATE INDEX IF NOT EXISTS idx_exam_paper_owners_user_id ON exam_paper_owners(user_id);
ALTER TABLE exam_papers ADD COLUMN IF NOT EXISTS user_id INTEGER;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'exam_papers_user_id_fkey'
  ) THEN
    ALTER TABLE exam_papers
      ADD CONSTRAINT exam_papers_user_id_fkey
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL;
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_exam_papers_user_id ON exam_papers(user_id);
COMMENT ON COLUMN exam_papers.paper_id IS '사용자가 제작한 시험지를 구분하는 시험지id. 같은 시험지의 문항은 같은 값을 가진다';
COMMENT ON COLUMN exam_papers.user_id IS '시험지를 만든 사용자 id. 기준 시험지는 비어 있다';
ALTER TABLE exam_papers ADD COLUMN IF NOT EXISTS reference_exam_sheet VARCHAR(200);
COMMENT ON COLUMN exam_papers.reference_exam_sheet IS '기준이 되는 기출 시험지 시기 (예: 26년1학년2학기중간). 사용자 시험지모델만 채운다';
ALTER TABLE exam_papers DROP CONSTRAINT IF EXISTS exam_papers_source_type_check;
ALTER TABLE exam_papers ADD CONSTRAINT exam_papers_source_type_check
  CHECK (source_type IS NULL OR source_type IN ('교과서', '모의고사', '부교재', '자작', '외부지문', '기타'));
CREATE INDEX IF NOT EXISTS idx_question_type_samples_question_type ON question_type_samples(question_type);
CREATE INDEX IF NOT EXISTS idx_spoken_sentence_book ON spoken_sentence(book);
CREATE INDEX IF NOT EXISTS idx_spoken_sentence_book_section_unit ON spoken_sentence(book, section, unit);
CREATE INDEX IF NOT EXISTS idx_webbook_progress_user_id ON webbook_progress(user_id);
CREATE INDEX IF NOT EXISTS idx_webbook_progress_spoken_sentence_id ON webbook_progress(spoken_sentence_id);
CREATE INDEX IF NOT EXISTS idx_webbook_progress_book_section_unit ON webbook_progress(book, section, unit);
CREATE INDEX IF NOT EXISTS idx_webbook_progress_created_at ON webbook_progress(created_at);
CREATE INDEX IF NOT EXISTS idx_blocks_id ON blocks(id);
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
CREATE INDEX IF NOT EXISTS idx_users_teacher_id ON users(teacher_id);
CREATE INDEX IF NOT EXISTS idx_users_teacher_email ON users(teacher_email);
CREATE INDEX IF NOT EXISTS idx_blocks_book ON blocks(book);
CREATE INDEX IF NOT EXISTS idx_blocks_lesson ON blocks(lesson);
CREATE INDEX IF NOT EXISTS idx_books_book_name ON books(book_name);
CREATE INDEX IF NOT EXISTS idx_books_unit ON books(unit);
CREATE INDEX IF NOT EXISTS idx_grammar_category1 ON grammar(category1);
CREATE INDEX IF NOT EXISTS idx_grammar_category2 ON grammar(category2);
CREATE INDEX IF NOT EXISTS idx_grammar_level ON grammar(level);
CREATE INDEX IF NOT EXISTS idx_user_progress_user_id ON user_progress(user_id);
CREATE INDEX IF NOT EXISTS idx_user_progress_book_unit ON user_progress(book_name, unit);
CREATE INDEX IF NOT EXISTS idx_user_progress_created_at ON user_progress(created_at);
CREATE INDEX IF NOT EXISTS idx_grammar_progress_user_id ON grammar_progress(user_id);
CREATE INDEX IF NOT EXISTS idx_grammar_progress_grammar_id ON grammar_progress(grammar_id);
CREATE INDEX IF NOT EXISTS idx_grammar_progress_created_at ON grammar_progress(created_at);
CREATE INDEX IF NOT EXISTS idx_blocks_progress_user_id ON blocks_progress(user_id);
CREATE INDEX IF NOT EXISTS idx_blocks_progress_blocks_id ON blocks_progress(blocks_id);
CREATE INDEX IF NOT EXISTS idx_blocks_progress_created_at ON blocks_progress(created_at);
CREATE INDEX IF NOT EXISTS idx_schools_sido ON schools(sido);
CREATE INDEX IF NOT EXISTS idx_schools_school_name ON schools(school_name);
CREATE INDEX IF NOT EXISTS idx_textbooks_title ON textbooks(title);
ALTER TABLE mock_exams ADD COLUMN IF NOT EXISTS grade VARCHAR(10);
COMMENT ON COLUMN mock_exams.grade IS '학년구분. 이름에 고1이 있으면 고1, 고2가 있으면 고2, 그 외는 고3';
ALTER TABLE textbooks ADD COLUMN IF NOT EXISTS category VARCHAR(50);
COMMENT ON COLUMN textbooks.category IS '공통영어, 심화영어 등. 제목에 공통영어가 있으면 공통영어, 없으면 심화영어';
CREATE INDEX IF NOT EXISTS idx_supplementary_books_book_name ON supplementary_books(book_name);

-- 샘플 데이터 (테스트용)
INSERT INTO users (username, is_admin) VALUES 
    ('홍길동', FALSE),
    ('김철수', FALSE),
    ('이영희', TRUE)  -- 관리자
ON CONFLICT (username) DO NOTHING;

INSERT INTO books (book_name, unit, english, korean, example) VALUES
    ('영어 기초 단어장', 'Unit 1', 'apple', '사과', 'I eat an apple every day.'),
    ('영어 기초 단어장', 'Unit 1', 'banana', '바나나', 'Bananas are yellow.'),
    ('영어 기초 단어장', 'Unit 1', 'orange', '오렌지', 'Orange juice is delicious.'),
    ('영어 기초 단어장', 'Unit 1', 'grape', '포도', 'I like purple grapes.'),
    ('영어 기초 단어장', 'Unit 1', 'watermelon', '수박', 'Watermelon is refreshing in summer.'),
    ('영어 기초 단어장', 'Unit 2', 'dog', '개, 강아지', 'My dog is very friendly.'),
    ('영어 기초 단어장', 'Unit 2', 'cat', '고양이', 'The cat is sleeping on the sofa.'),
    ('영어 기초 단어장', 'Unit 2', 'bird', '새', 'Birds can fly in the sky.'),
    ('영어 기초 단어장', 'Unit 2', 'fish', '물고기', 'Fish live in water.'),
    ('영어 기초 단어장', 'Unit 2', 'rabbit', '토끼', 'Rabbits have long ears.'),
    ('TOEIC 필수 단어', 'Chapter 1', 'achieve', '달성하다, 성취하다', 'She achieved her goal.'),
    ('TOEIC 필수 단어', 'Chapter 1', 'acquire', '획득하다, 습득하다', 'He acquired new skills.'),
    ('TOEIC 필수 단어', 'Chapter 1', 'benefit', '이익, 혜택', 'There are many benefits to exercise.'),
    ('TOEIC 필수 단어', 'Chapter 1', 'budget', '예산', 'We need to stay within budget.'),
    ('TOEIC 필수 단어', 'Chapter 1', 'confirm', '확인하다', 'Please confirm your reservation.')
ON CONFLICT DO NOTHING;

-- 센텀여고 26학년도 2학년 2학기 중간 시험지
INSERT INTO exam_papers (school, exam_sheet, order_no, composition_no, sources, answer_format, question_type)
VALUES
    ('센텀여고', '26년2학년2학기중간', 1, '1', '2024학년도 10월 고2 전국연합학력평가,2025학년도 10월 고2 전국연합학력평가,2026학년도 10월 고2 전국연합학력평가', '객관식', '주제'),
    ('센텀여고', '26년2학년2학기중간', 2, '2', 'Lesson 2 The Future on Our Plates,Lesson 3 Mathematics Is More Than Just Numbers,Lesson 4 Colorful Stories of Colors', '객관식', '일치'),
    ('센텀여고', '26년2학년2학기중간', 3, '서답형 1', 'Lesson 2 The Future on Our Plates,Lesson 3 Mathematics Is More Than Just Numbers,Lesson 4 Colorful Stories of Colors', '주관식', '국어영작'),
    ('센텀여고', '26년2학년2학기중간', 4, '3', '외부', '객관식', '어법'),
    ('센텀여고', '26년2학년2학기중간', 5, '4', 'Lesson 2 The Future on Our Plates,Lesson 3 Mathematics Is More Than Just Numbers,Lesson 4 Colorful Stories of Colors', '객관식', '낱말'),
    ('센텀여고', '26년2학년2학기중간', 6, '5', 'Lesson 2 The Future on Our Plates,Lesson 3 Mathematics Is More Than Just Numbers,Lesson 4 Colorful Stories of Colors', '객관식', '제목'),
    ('센텀여고', '26년2학년2학기중간', 7, '단답형 1', 'Lesson 2 The Future on Our Plates,Lesson 3 Mathematics Is More Than Just Numbers,Lesson 4 Colorful Stories of Colors', '주관식', '국어낱말'),
    ('센텀여고', '26년2학년2학기중간', 8, '6', '2024학년도 10월 고2 전국연합학력평가,2025학년도 10월 고2 전국연합학력평가,2026학년도 10월 고2 전국연합학력평가', '객관식', '낱말'),
    ('센텀여고', '26년2학년2학기중간', 9, '서답형 2', '2024학년도 10월 고2 전국연합학력평가,2025학년도 10월 고2 전국연합학력평가,2026학년도 10월 고2 전국연합학력평가', '주관식', '국어영작'),
    ('센텀여고', '26년2학년2학기중간', 10, '7', 'Lesson 2 The Future on Our Plates,Lesson 3 Mathematics Is More Than Just Numbers,Lesson 4 Colorful Stories of Colors', '객관식', '삽입'),
    ('센텀여고', '26년2학년2학기중간', 11, '8', '2024학년도 10월 고2 전국연합학력평가,2025학년도 10월 고2 전국연합학력평가,2026학년도 10월 고2 전국연합학력평가', '객관식', '삽입'),
    ('센텀여고', '26년2학년2학기중간', 12, '단답형 2', 'Lesson 2 The Future on Our Plates,Lesson 3 Mathematics Is More Than Just Numbers,Lesson 4 Colorful Stories of Colors', '주관식', '주관식요약'),
    ('센텀여고', '26년2학년2학기중간', 13, '9', '2024학년도 10월 고2 전국연합학력평가,2025학년도 10월 고2 전국연합학력평가,2026학년도 10월 고2 전국연합학력평가', '객관식', '어법'),
    ('센텀여고', '26년2학년2학기중간', 14, '서답형 3', '2024학년도 10월 고2 전국연합학력평가,2025학년도 10월 고2 전국연합학력평가,2026학년도 10월 고2 전국연합학력평가', '주관식', '추론영작'),
    ('센텀여고', '26년2학년2학기중간', 15, '10', 'Lesson 2 The Future on Our Plates,Lesson 3 Mathematics Is More Than Just Numbers,Lesson 4 Colorful Stories of Colors', '객관식', '주제'),
    ('센텀여고', '26년2학년2학기중간', 16, '11', 'Lesson 2 The Future on Our Plates,Lesson 3 Mathematics Is More Than Just Numbers,Lesson 4 Colorful Stories of Colors', '객관식', '어법'),
    ('센텀여고', '26년2학년2학기중간', 17, '12', '외부', '객관식', '순서'),
    ('센텀여고', '26년2학년2학기중간', 18, '13', '2024학년도 10월 고2 전국연합학력평가,2025학년도 10월 고2 전국연합학력평가,2026학년도 10월 고2 전국연합학력평가', '객관식', '순서'),
    ('센텀여고', '26년2학년2학기중간', 19, '서답형 4', 'Lesson 2 The Future on Our Plates,Lesson 3 Mathematics Is More Than Just Numbers,Lesson 4 Colorful Stories of Colors', '주관식', '국어영작'),
    ('센텀여고', '26년2학년2학기중간', 20, '14', 'Lesson 2 The Future on Our Plates,Lesson 3 Mathematics Is More Than Just Numbers,Lesson 4 Colorful Stories of Colors', '객관식', '빈칸'),
    ('센텀여고', '26년2학년2학기중간', 21, '15', '외부', '객관식', '빈칸'),
    ('센텀여고', '26년2학년2학기중간', 22, '16', 'Lesson 2 The Future on Our Plates,Lesson 3 Mathematics Is More Than Just Numbers,Lesson 4 Colorful Stories of Colors', '객관식', '빈칸'),
    ('센텀여고', '26년2학년2학기중간', 23, '17', 'Lesson 2 The Future on Our Plates,Lesson 3 Mathematics Is More Than Just Numbers,Lesson 4 Colorful Stories of Colors', '객관식', '빈칸'),
    ('센텀여고', '26년2학년2학기중간', 24, '18', '2024학년도 10월 고2 전국연합학력평가,2025학년도 10월 고2 전국연합학력평가,2026학년도 10월 고2 전국연합학력평가', '객관식', '빈칸'),
    ('센텀여고', '26년2학년2학기중간', 25, '19', '2024학년도 10월 고2 전국연합학력평가,2025학년도 10월 고2 전국연합학력평가,2026학년도 10월 고2 전국연합학력평가', '객관식', '빈칸'),
    ('센텀여고', '26년2학년2학기중간', 26, '20', '2024학년도 10월 고2 전국연합학력평가,2025학년도 10월 고2 전국연합학력평가,2026학년도 10월 고2 전국연합학력평가', '객관식', '삽입'),
    ('센텀여고', '26년2학년2학기중간', 27, '서답형 5', '2024학년도 10월 고2 전국연합학력평가,2025학년도 10월 고2 전국연합학력평가,2026학년도 10월 고2 전국연합학력평가', '주관식', '추론영작'),
    ('센텀여고', '26년2학년2학기중간', 28, '21', 'Lesson 2 The Future on Our Plates,Lesson 3 Mathematics Is More Than Just Numbers,Lesson 4 Colorful Stories of Colors', '객관식', '요약'),
    ('센텀여고', '26년2학년2학기중간', 29, '22', 'Lesson 2 The Future on Our Plates,Lesson 3 Mathematics Is More Than Just Numbers,Lesson 4 Colorful Stories of Colors', '객관식', '순서'),
    ('센텀여고', '26년2학년2학기중간', 30, '23', 'Lesson 2 The Future on Our Plates,Lesson 3 Mathematics Is More Than Just Numbers,Lesson 4 Colorful Stories of Colors', '객관식', '요지'),
    ('센텀여고', '26년2학년2학기중간', 31, '24', '2024학년도 10월 고2 전국연합학력평가,2025학년도 10월 고2 전국연합학력평가,2026학년도 10월 고2 전국연합학력평가', '객관식', '요약'),
    ('센텀여고', '26년2학년2학기중간', 32, '서답형 6', '국어영작', '주관식', '국어영작')
ON CONFLICT (school, exam_sheet, order_no) WHERE paper_id IS NULL DO NOTHING;

-- 샘플 시험지의 출처 구분. 이미 값이 있으면 건드리지 않는다.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'exam_papers'
      AND column_name = 'source_type'
  ) THEN
    UPDATE exam_papers
    SET source_type = '모의고사'
    WHERE source_type IS NULL
      AND sources = '2024학년도 10월 고2 전국연합학력평가,2025학년도 10월 고2 전국연합학력평가,2026학년도 10월 고2 전국연합학력평가';

    UPDATE exam_papers
    SET source_type = '교과서'
    WHERE source_type IS NULL
      AND sources = 'Lesson 2 The Future on Our Plates,Lesson 3 Mathematics Is More Than Just Numbers,Lesson 4 Colorful Stories of Colors';

    UPDATE exam_papers
    SET source_type = '외부지문'
    WHERE source_type IS NULL
      AND sources = '외부';
  END IF;
END $$;
