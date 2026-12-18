import { useState, useEffect, useRef } from 'react'
import './App.css'
import {
  EXAM_SHEET_YEAR_OPTIONS,
  EXAM_SHEET_GRADE_OPTIONS,
  EXAM_SHEET_SEMESTER_OPTIONS,
  EXAM_SHEET_EXAM_TYPE_OPTIONS,
  buildExamSheetKey,
  formatExamSheetYearLabel,
} from './examSheetPeriod.js'

// API 베이스 URL (프로덕션에서는 환경변수 사용)
const API_BASE = import.meta.env.VITE_API_URL || '/api'

// 휴대폰 사진은 커서 AI 전송 한도(장당 5MB)를 넘을 수 있으므로, 긴 변 2000px JPEG로 줄인다
async function shrinkImageForUpload(file, maxSide = 2000) {
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85))
    if (!blob) return file
    const baseName = file.name.replace(/\.[^.]+$/, '')
    return new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' })
  } catch {
    return file // 브라우저가 읽지 못하는 형식이면 원본 그대로 보낸다
  }
}

function fitExamQuestionField(element) {
  if (!element) return
  element.style.height = 'auto'
  const border = element.offsetHeight - element.clientHeight
  element.style.height = `${element.scrollHeight + border}px`
}

function splitMeaningBlocks(english) {
  const parts = String(english ?? '').split('/').map((part) => part.trim())
  return parts.length > 0 ? parts : ['']
}

function englishPassage(english) {
  return String(english ?? '').replace(/\//g, ' ').replace(/\s+/g, ' ').trim()
}

function examCompositionLabel(compositionNo) {
  const value = String(compositionNo ?? '').trim()
  if (!value) return ''
  return /[.。]$/.test(value) ? `${value} ` : `${value}. `
}

function examMetaLine(item) {
  const tail = [item.examScope, item.questionType]
    .map((part) => String(part ?? '').trim())
    .filter(Boolean)
    .join(' ')
  return tail ? `${item.orderNo}] ${tail}` : `${item.orderNo}]`
}

function splitExamQuestion(question) {
  const body = String(question ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim()
    || '조건에 맞는 문제가 없습니다.'
  const newline = body.indexOf('\n')
  if (newline === -1) return { first: body, rest: '' }
  return { first: body.slice(0, newline), rest: body.slice(newline + 1) }
}

function examTargetScopeRows(targetScopes) {
  if (!targetScopes) return []
  const rows = []
  const textbook = Array.isArray(targetScopes.textbook) ? targetScopes.textbook : []
  const mockExams = Array.isArray(targetScopes.mockExams) ? targetScopes.mockExams : []
  const supplementary = Array.isArray(targetScopes.supplementary) ? targetScopes.supplementary : []
  if (textbook.length > 0) rows.push({ key: 'textbook', label: '교과서', text: textbook.join(', ') })
  if (mockExams.length > 0) rows.push({ key: 'mock', label: '모의고사', text: mockExams.join(', ') })
  if (supplementary.length > 0) rows.push({ key: 'supp', label: '부교재', text: supplementary.join(', ') })
  return rows
}

function examRichText(text) {
  const source = String(text ?? '')
  const nodes = []
  const pattern = /<u>([\s\S]*?)<\/u>/gi
  let cursor = 0
  let index = 0
  for (const match of source.matchAll(pattern)) {
    if (match.index > cursor) nodes.push(source.slice(cursor, match.index))
    nodes.push(<u key={index}>{match[1]}</u>)
    index += 1
    cursor = match.index + match[0].length
  }
  if (cursor < source.length) nodes.push(source.slice(cursor))
  return nodes
}

function App() {
  const [activeTab, setActiveTab] = useState('quiz')
  
  // 사용자 관련 상태
  const [userName, setUserName] = useState('')
  const [userEmail, setUserEmail] = useState('')
  const [userPassword, setUserPassword] = useState('')
  const [userId, setUserId] = useState(null)
  const [isVerified, setIsVerified] = useState(false)
  const [isAdmin, setIsAdmin] = useState(false)
  const [userRole, setUserRole] = useState('') // 'teacher' | 'student'
  const [verifyError, setVerifyError] = useState('')
  const [authMode, setAuthMode] = useState('login') // 'login' or 'register'
  const [signupRole, setSignupRole] = useState('student') // 'student' or 'teacher'
  const [teacherEmailInput, setTeacherEmailInput] = useState('')
  const [accessToken, setAccessToken] = useState(localStorage.getItem('accessToken') || '')
  const [refreshToken, setRefreshToken] = useState(localStorage.getItem('refreshToken') || '')
  
  // 단어장/단원 관련 상태
  const [books, setBooks] = useState([])
  const [selectedBook, setSelectedBook] = useState('')
  const [units, setUnits] = useState([])
  const [selectedUnit, setSelectedUnit] = useState('')
  const [showBookDropdown, setShowBookDropdown] = useState(false)
  const [showUnitDropdown, setShowUnitDropdown] = useState(false)
  
  // 퀴즈 설정 상태
  const [practiceMode, setPracticeMode] = useState('english') // 'english' or 'korean'
  const [koreanAnswerType, setKoreanAnswerType] = useState('one') // 'one' or 'all'
  
  // 퀴즈 진행 상태
  const [words, setWords] = useState([])
  const [currentWordIndex, setCurrentWordIndex] = useState(0)
  const [userAnswer, setUserAnswer] = useState('')
  const [feedback, setFeedback] = useState(null)
  const [isQuizStarted, setIsQuizStarted] = useState(false)
  const [isQuizFinished, setIsQuizFinished] = useState(false)
  
  // 라운드 관련 상태
  const [round, setRound] = useState(1)
  const [wrongWordsInRound, setWrongWordsInRound] = useState([])
  const [isRetryMode, setIsRetryMode] = useState(false)
  const [retryWords, setRetryWords] = useState([])
  const [retryIndex, setRetryIndex] = useState(0)
  
  // 수행 확인 관련 상태
  const [allUsers, setAllUsers] = useState([])
  const [selectedUserId, setSelectedUserId] = useState('')
  const [selectedDate, setSelectedDate] = useState('')
  const [progressRecords, setProgressRecords] = useState([])
  const [progressStats, setProgressStats] = useState(null)
  const [isLoadingProgress, setIsLoadingProgress] = useState(false)
  const [reviewSubTab, setReviewSubTab] = useState('words') // 'words' | 'grammar' | 'blocks' | 'webbook'
  const [grammarProgressRecords, setGrammarProgressRecords] = useState([])
  const [grammarProgressStats, setGrammarProgressStats] = useState(null)
  const [isLoadingGrammarProgress, setIsLoadingGrammarProgress] = useState(false)
  const [blocksProgressRecords, setBlocksProgressRecords] = useState([])
  const [blocksProgressStats, setBlocksProgressStats] = useState(null)
  const [isLoadingBlocksProgress, setIsLoadingBlocksProgress] = useState(false)
  const [webbookProgressRecords, setWebbookProgressRecords] = useState([])
  const [webbookProgressStats, setWebbookProgressStats] = useState(null)
  const [isLoadingWebbookProgress, setIsLoadingWebbookProgress] = useState(false)

  // 관리자 페이지 관련 상태
  const [adminUsers, setAdminUsers] = useState([])
  const [adminStats, setAdminStats] = useState(null)
  const [newUserName, setNewUserName] = useState('')
  const [newUserIsAdmin, setNewUserIsAdmin] = useState(false)
  const [isLoadingAdmin, setIsLoadingAdmin] = useState(false)
  const [adminError, setAdminError] = useState('')
  const [adminSubTab, setAdminSubTab] = useState('users') // 'users', 'stats', 'books', 'grammar', 'blockwriting', 'webbook', 'examQuestions', 'examPapers', 'questionTypeSamples', 'questionBank'

  // 단어장 관리 관련 상태
  const [adminBooks, setAdminBooks] = useState([])
  const [uploadFile, setUploadFile] = useState(null)
  const [isUploading, setIsUploading] = useState(false)
  const [uploadResult, setUploadResult] = useState(null)

  // 문법 관리 관련 상태
  const [adminGrammar, setAdminGrammar] = useState([])
  const [grammarUploadFile, setGrammarUploadFile] = useState(null)
  const [isGrammarUploading, setIsGrammarUploading] = useState(false)
  const [grammarUploadResult, setGrammarUploadResult] = useState(null)

  // 블럭영작 관리 관련 상태
  const [adminBlockwriting, setAdminBlockwriting] = useState([])
  const [blockwritingUploadFile, setBlockwritingUploadFile] = useState(null)
  const [isBlockwritingUploading, setIsBlockwritingUploading] = useState(false)
  const [blockwritingUploadResult, setBlockwritingUploadResult] = useState(null)

  // webbook 관리 (spoken_sentence) 관련 상태
  const [adminWebbooks, setAdminWebbooks] = useState([])
  const [webbookUploadFile, setWebbookUploadFile] = useState(null)
  const [isWebbookUploading, setIsWebbookUploading] = useState(false)
  const [webbookUploadResult, setWebbookUploadResult] = useState(null)

  // 문제만들기 관리 (exam_questions) 관련 상태
  const [adminExamQuestions, setAdminExamQuestions] = useState([])
  const [examQuestionUploadFile, setExamQuestionUploadFile] = useState(null)
  const [isExamQuestionUploading, setIsExamQuestionUploading] = useState(false)
  const [examQuestionUploadResult, setExamQuestionUploadResult] = useState(null)
  const [adminQuestionTypeSamples, setAdminQuestionTypeSamples] = useState([])
  const [questionTypeSampleUploadFile, setQuestionTypeSampleUploadFile] = useState(null)
  const [isQuestionTypeSampleUploading, setIsQuestionTypeSampleUploading] = useState(false)
  const [questionTypeSampleUploadResult, setQuestionTypeSampleUploadResult] = useState(null)

  // 시험지 관리 (exam_papers) 관련 상태
  const [adminExamPapers, setAdminExamPapers] = useState([])
  const [adminExamPaperItems, setAdminExamPaperItems] = useState([])
  const [examPaperUploadFile, setExamPaperUploadFile] = useState(null)
  const [isExamPaperUploading, setIsExamPaperUploading] = useState(false)
  const [examPaperUploadResult, setExamPaperUploadResult] = useState(null)

  // 문제 만들기: 학교 / 시기별시험지 선택
  const [examSchools, setExamSchools] = useState([])
  const [selectedExamSchool, setSelectedExamSchool] = useState('')
  const [showExamSchoolDropdown, setShowExamSchoolDropdown] = useState(false)
  const [isNewExamMode, setIsNewExamMode] = useState(false) // 문제 만들기 > 새로 만들기 모드
  const [newExamImageFiles, setNewExamImageFiles] = useState([]) // 새로 만들기: 문제지 사진들
  const [newExamPdfFile, setNewExamPdfFile] = useState(null) // 새로 만들기: 문제지 PDF
  const [isAnalyzingNewExam, setIsAnalyzingNewExam] = useState(false)
  const [isDownloadingAnalysis, setIsDownloadingAnalysis] = useState(false)
  const [analysisPdfError, setAnalysisPdfError] = useState('')
  const [newExamAnalysis, setNewExamAnalysis] = useState([]) // 문항별 유형 분석 결과
  const [newExamAnalysisError, setNewExamAnalysisError] = useState('')
  const [newExamTypeMessage, setNewExamTypeMessage] = useState('')
  // 문항 분석: schools 테이블의 시도 → 시군구 → 학교명
  const [schoolSidoList, setSchoolSidoList] = useState([])
  const [schoolSigunguList, setSchoolSigunguList] = useState([])
  const [schoolNameList, setSchoolNameList] = useState([])
  const [selectedSchoolSido, setSelectedSchoolSido] = useState('')
  const [selectedSchoolSigungu, setSelectedSchoolSigungu] = useState('')
  const [selectedSchoolName, setSelectedSchoolName] = useState('')
  const [showSchoolSidoDropdown, setShowSchoolSidoDropdown] = useState(false)
  const [showSchoolSigunguDropdown, setShowSchoolSigunguDropdown] = useState(false)
  const [showSchoolNameDropdown, setShowSchoolNameDropdown] = useState(false)
  const [newExamSheetYear, setNewExamSheetYear] = useState('')
  const [newExamSheetGrade, setNewExamSheetGrade] = useState('')
  const [newExamSheetSemester, setNewExamSheetSemester] = useState('')
  const [newExamSheetExamType, setNewExamSheetExamType] = useState('')
  const [showNewExamYearDropdown, setShowNewExamYearDropdown] = useState(false)
  const [showNewExamGradeDropdown, setShowNewExamGradeDropdown] = useState(false)
  const [showNewExamSemesterDropdown, setShowNewExamSemesterDropdown] = useState(false)
  const [showNewExamExamTypeDropdown, setShowNewExamExamTypeDropdown] = useState(false)
  const [targetExamSheetYear, setTargetExamSheetYear] = useState('')
  const [targetExamSheetGrade, setTargetExamSheetGrade] = useState('')
  const [targetExamSheetSemester, setTargetExamSheetSemester] = useState('')
  const [targetExamSheetExamType, setTargetExamSheetExamType] = useState('')
  const [showTargetExamYearDropdown, setShowTargetExamYearDropdown] = useState(false)
  const [showTargetExamGradeDropdown, setShowTargetExamGradeDropdown] = useState(false)
  const [showTargetExamSemesterDropdown, setShowTargetExamSemesterDropdown] = useState(false)
  const [showTargetExamExamTypeDropdown, setShowTargetExamExamTypeDropdown] = useState(false)
  const [isSchoolSigunguLoading, setIsSchoolSigunguLoading] = useState(false)
  const [isSchoolNameLoading, setIsSchoolNameLoading] = useState(false)
  // 문항 분석: 교과서 시험범위
  const [textbookTitleList, setTextbookTitleList] = useState([])
  const [textbookCategoryList, setTextbookCategoryList] = useState([])
  const [selectedTextbookCategory, setSelectedTextbookCategory] = useState('')
  const [showTextbookCategoryDropdown, setShowTextbookCategoryDropdown] = useState(false)
  const [isTextbookTitlesLoading, setIsTextbookTitlesLoading] = useState(false)
  const [selectedTextbookTitle, setSelectedTextbookTitle] = useState('')
  const [showTextbookDropdown, setShowTextbookDropdown] = useState(false)
  const [textbookUnitList, setTextbookUnitList] = useState([])
  const [selectedTextbookUnits, setSelectedTextbookUnits] = useState([])
  const [isTextbookUnitsLoading, setIsTextbookUnitsLoading] = useState(false)
  const [mockExamGradeList, setMockExamGradeList] = useState([])
  const [selectedMockExamGrade, setSelectedMockExamGrade] = useState('')
  const [showMockGradeDropdown, setShowMockGradeDropdown] = useState(false)
  const [mockExamList, setMockExamList] = useState([])
  const [showMockExamDropdown, setShowMockExamDropdown] = useState(false)
  const [isMockExamNamesLoading, setIsMockExamNamesLoading] = useState(false)
  const [selectedMockExams, setSelectedMockExams] = useState([])
  const [supplementaryBookList, setSupplementaryBookList] = useState([])
  const [selectedSupplementaryBook, setSelectedSupplementaryBook] = useState('')
  const [showSupplementaryDropdown, setShowSupplementaryDropdown] = useState(false)
  const [supplementaryScopeList, setSupplementaryScopeList] = useState([])
  const [selectedSupplementaryScopes, setSelectedSupplementaryScopes] = useState([])
  const [isSupplementaryScopesLoading, setIsSupplementaryScopesLoading] = useState(false)
  // 만들 시험지 범위. 기출 시험지 범위와 따로 고른다.
  const [targetTextbookTitleList, setTargetTextbookTitleList] = useState([])
  const [selectedTargetTextbookCategory, setSelectedTargetTextbookCategory] = useState('')
  const [showTargetTextbookCategoryDropdown, setShowTargetTextbookCategoryDropdown] = useState(false)
  const [isTargetTextbookTitlesLoading, setIsTargetTextbookTitlesLoading] = useState(false)
  const [selectedTargetTextbookTitle, setSelectedTargetTextbookTitle] = useState('')
  const [showTargetTextbookDropdown, setShowTargetTextbookDropdown] = useState(false)
  const [targetTextbookUnitList, setTargetTextbookUnitList] = useState([])
  const [selectedTargetTextbookUnits, setSelectedTargetTextbookUnits] = useState([])
  const [isTargetTextbookUnitsLoading, setIsTargetTextbookUnitsLoading] = useState(false)
  const [selectedTargetMockExamGrade, setSelectedTargetMockExamGrade] = useState('')
  const [showTargetMockGradeDropdown, setShowTargetMockGradeDropdown] = useState(false)
  const [targetMockExamList, setTargetMockExamList] = useState([])
  const [showTargetMockExamDropdown, setShowTargetMockExamDropdown] = useState(false)
  const [isTargetMockExamNamesLoading, setIsTargetMockExamNamesLoading] = useState(false)
  const [selectedTargetMockExams, setSelectedTargetMockExams] = useState([])
  const [selectedTargetSupplementaryBook, setSelectedTargetSupplementaryBook] = useState('')
  const [showTargetSupplementaryDropdown, setShowTargetSupplementaryDropdown] = useState(false)
  const [targetSupplementaryScopeList, setTargetSupplementaryScopeList] = useState([])
  const [selectedTargetSupplementaryScopes, setSelectedTargetSupplementaryScopes] = useState([])
  const [isTargetSupplementaryScopesLoading, setIsTargetSupplementaryScopesLoading] = useState(false)
  // 문제은행 범위. 새로 만들기 화면의 선택과 따로 고른다.
  const [bankTextbookTitleList, setBankTextbookTitleList] = useState([])
  const [selectedBankTextbookCategory, setSelectedBankTextbookCategory] = useState('')
  const [showBankTextbookCategoryDropdown, setShowBankTextbookCategoryDropdown] = useState(false)
  const [isBankTextbookTitlesLoading, setIsBankTextbookTitlesLoading] = useState(false)
  const [selectedBankTextbookTitle, setSelectedBankTextbookTitle] = useState('')
  const [showBankTextbookDropdown, setShowBankTextbookDropdown] = useState(false)
  const [bankTextbookUnitList, setBankTextbookUnitList] = useState([])
  const [selectedBankTextbookUnits, setSelectedBankTextbookUnits] = useState([])
  const [isBankTextbookUnitsLoading, setIsBankTextbookUnitsLoading] = useState(false)
  const [selectedBankMockExamGrade, setSelectedBankMockExamGrade] = useState('')
  const [showBankMockGradeDropdown, setShowBankMockGradeDropdown] = useState(false)
  const [bankMockExamList, setBankMockExamList] = useState([])
  const [isBankMockExamNamesLoading, setIsBankMockExamNamesLoading] = useState(false)
  const [selectedBankMockExams, setSelectedBankMockExams] = useState([])
  const [selectedBankSupplementaryBook, setSelectedBankSupplementaryBook] = useState('')
  const [showBankSupplementaryDropdown, setShowBankSupplementaryDropdown] = useState(false)
  const [bankSupplementaryScopeList, setBankSupplementaryScopeList] = useState([])
  const [selectedBankSupplementaryScopes, setSelectedBankSupplementaryScopes] = useState([])
  const [isBankSupplementaryScopesLoading, setIsBankSupplementaryScopesLoading] = useState(false)
  const [bankUploadFile, setBankUploadFile] = useState(null)
  const [isMakingBankQuestions, setIsMakingBankQuestions] = useState(false)
  const [bankQuestionMessage, setBankQuestionMessage] = useState('')
  const [bankQuestionError, setBankQuestionError] = useState('')
  const [examSheets, setExamSheets] = useState([])
  const [selectedExamSheet, setSelectedExamSheet] = useState('')
  const [showExamSheetDropdown, setShowExamSheetDropdown] = useState(false)
  const [generatedExamReferenceSheet, setGeneratedExamReferenceSheet] = useState('')
  const [generatedExamTargetScopes, setGeneratedExamTargetScopes] = useState({
    textbook: [],
    mockExams: [],
    supplementary: [],
  })
  const [generatedExamItems, setGeneratedExamItems] = useState([])
  const [isGeneratingExam, setIsGeneratingExam] = useState(false)
  const [isDownloadingExam, setIsDownloadingExam] = useState(false)
  const [examGenerateError, setExamGenerateError] = useState('')
  const [examPdfError, setExamPdfError] = useState('')
  const [isSavingExamModel, setIsSavingExamModel] = useState(false)
  const [examModelMessage, setExamModelMessage] = useState('')
  const [examModelError, setExamModelError] = useState('')
  const examBuildRequestRef = useRef(0)
  const bankMakeLockRef = useRef(false)

  // 블럭 영작 학습 관련 상태
  const [blockwritingBooks, setBlockwritingBooks] = useState([])
  const [selectedBlockwritingBook, setSelectedBlockwritingBook] = useState('')
  const [showBlockwritingBookDropdown, setShowBlockwritingBookDropdown] = useState(false)
  const [blockwritingLessons, setBlockwritingLessons] = useState([])
  const [selectedBlockwritingLesson, setSelectedBlockwritingLesson] = useState('')
  const [showBlockwritingLessonDropdown, setShowBlockwritingLessonDropdown] = useState(false)
  const [blockwritingSentenceNumbers, setBlockwritingSentenceNumbers] = useState([])
  const [selectedBlockwritingSentenceNumber, setSelectedBlockwritingSentenceNumber] = useState('')
  const [showBlockwritingSentenceNumberDropdown, setShowBlockwritingSentenceNumberDropdown] = useState(false)
  const [blockwritingQuestions, setBlockwritingQuestions] = useState([])
  const [currentBlockwritingIndex, setCurrentBlockwritingIndex] = useState(0)
  const [blockwritingAnswer, setBlockwritingAnswer] = useState('')
  const [isBlockwritingStarted, setIsBlockwritingStarted] = useState(false)
  
  // 블럭 영작 단위 블럭 관련 상태
  const [koreanBlocks, setKoreanBlocks] = useState([]) // 한글 단위 블럭 배열
  const [englishBlocks, setEnglishBlocks] = useState([]) // 영어 단위 블럭 배열
  const [currentUnitBlockIndex, setCurrentUnitBlockIndex] = useState(0) // 현재 단위 블럭 인덱스
  const [completedBlocks, setCompletedBlocks] = useState([]) // 완료된 블럭 인덱스 배열
  const [blockwritingPhase, setBlockwritingPhase] = useState('block') // 'block' | 'full' - 단위블럭 모드 또는 전체문장 모드
  const [showKoreanBlocks, setShowKoreanBlocks] = useState(true) // 한글 블럭 표시 여부
  
  // 블럭 영작 모달 관련 상태
  const [showBlockwritingModal, setShowBlockwritingModal] = useState(false)
  const [blockwritingModalType, setBlockwritingModalType] = useState('') // 'incorrect' | 'success' | 'lessonComplete'
  const [blockwritingModalContent, setBlockwritingModalContent] = useState({ correctAnswer: '' })

  // 블럭 해석
  const [blockInterpretBooks, setBlockInterpretBooks] = useState([])
  const [selectedBlockInterpretBook, setSelectedBlockInterpretBook] = useState('')
  const [showBlockInterpretBookDropdown, setShowBlockInterpretBookDropdown] = useState(false)
  const [blockInterpretLessons, setBlockInterpretLessons] = useState([])
  const [selectedBlockInterpretLesson, setSelectedBlockInterpretLesson] = useState('')
  const [showBlockInterpretLessonDropdown, setShowBlockInterpretLessonDropdown] = useState(false)
  const [blockInterpretSentences, setBlockInterpretSentences] = useState([])
  const [blockInterpretIndex, setBlockInterpretIndex] = useState(0)
  const [blockInterpretAnswers, setBlockInterpretAnswers] = useState([])
  const [blockInterpretMarks, setBlockInterpretMarks] = useState([])
  const [blockInterpretSentenceAnswer, setBlockInterpretSentenceAnswer] = useState('')
  const [blockInterpretSentenceMark, setBlockInterpretSentenceMark] = useState('')
  const [blockInterpretTranslations, setBlockInterpretTranslations] = useState([])
  const [blockInterpretChecking, setBlockInterpretChecking] = useState('')
  const [blockInterpretError, setBlockInterpretError] = useState('')
  const [showBlockInterpretComplete, setShowBlockInterpretComplete] = useState(false)
  const blockInterpretAdvanceRef = useRef(null)
  const blockInterpretSentenceRef = useRef(null)

  // web book 학습 관련 상태
  const [webbookBooks, setWebbookBooks] = useState([])
  const [selectedWebbookBook, setSelectedWebbookBook] = useState('')
  const [showWebbookBookDropdown, setShowWebbookBookDropdown] = useState(false)
  const [webbookSections, setWebbookSections] = useState([])
  const [selectedWebbookSection, setSelectedWebbookSection] = useState('')
  const [showWebbookSectionDropdown, setShowWebbookSectionDropdown] = useState(false)
  const [webbookUnits, setWebbookUnits] = useState([])
  const [selectedWebbookUnit, setSelectedWebbookUnit] = useState('')
  const [showWebbookUnitDropdown, setShowWebbookUnitDropdown] = useState(false)
  const [webbookSentences, setWebbookSentences] = useState([])
  const [currentWebbookIndex, setCurrentWebbookIndex] = useState(0)
  const [isWebbookStarted, setIsWebbookStarted] = useState(false)
  const [isWebbookListening, setIsWebbookListening] = useState(false)
  const [webbookSpeechSupported, setWebbookSpeechSupported] = useState(true)
  const [showWebbookModal, setShowWebbookModal] = useState(false)
  const [webbookModalType, setWebbookModalType] = useState('') // 'incorrect' | 'success' | 'unitComplete'
  const [webbookModalContent, setWebbookModalContent] = useState({
    correctAnswer: '',
    userAnswer: '',
    attemptNumber: 1,
    wordMatchRatio: 0,
    countsAsMicAttempt: false
  })

  // 문법 익히기 관련 상태
  const [grammarCategory1List, setGrammarCategory1List] = useState([])
  const [selectedGrammarCategory1, setSelectedGrammarCategory1] = useState('')
  const [showGrammarCategory1Dropdown, setShowGrammarCategory1Dropdown] = useState(false)
  
  const [grammarCategory2List, setGrammarCategory2List] = useState([])
  const [selectedGrammarCategory2, setSelectedGrammarCategory2] = useState('')
  const [showGrammarCategory2Dropdown, setShowGrammarCategory2Dropdown] = useState(false)
  
  const [grammarLevelList, setGrammarLevelList] = useState([])
  const [selectedGrammarLevel, setSelectedGrammarLevel] = useState('')
  const [showGrammarLevelDropdown, setShowGrammarLevelDropdown] = useState(false)
  
  const [grammarInstructionList, setGrammarInstructionList] = useState([])
  const [selectedGrammarInstruction, setSelectedGrammarInstruction] = useState('')
  const [showGrammarInstructionDropdown, setShowGrammarInstructionDropdown] = useState(false)
  
  const [grammarQuestions, setGrammarQuestions] = useState([])
  const [currentGrammarQuestionIndex, setCurrentGrammarQuestionIndex] = useState(0)
  const [grammarAnswer, setGrammarAnswer] = useState('')
  const [grammarFeedback, setGrammarFeedback] = useState(null)
  const [isGrammarQuizStarted, setIsGrammarQuizStarted] = useState(false)
  const [isGrammarQuizFinished, setIsGrammarQuizFinished] = useState(false)
  const [showGrammarModal, setShowGrammarModal] = useState(false)
  const [grammarModalContent, setGrammarModalContent] = useState({ correctAnswer: '' })
  
  // 문법 라운드 관련 상태
  const [grammarRound, setGrammarRound] = useState(1)
  const [wrongGrammarQuestionsInRound, setWrongGrammarQuestionsInRound] = useState([])
  const [isGrammarRetryMode, setIsGrammarRetryMode] = useState(false)
  const [grammarRetryQuestions, setGrammarRetryQuestions] = useState([])
  const [grammarRetryIndex, setGrammarRetryIndex] = useState(0)

  // 정답 입력창 ref
  const answerInputRef = useRef(null)
  const grammarAnswerInputRef = useRef(null)

  // feedback이 null로 바뀌면 (다음 문제로 넘어가면) 입력창에 자동 focus
  useEffect(() => {
    if (feedback === null && isQuizStarted && !isQuizFinished) {
      answerInputRef.current?.focus()
    }
  }, [feedback, isQuizStarted, isQuizFinished])

  // 오답 피드백 상태에서 Enter 키를 누르면 다음 문제로 이동
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Enter' && feedback && feedback.type === 'incorrect') {
        moveToNextWord()
        answerInputRef.current?.focus()
      }
    }

    if (feedback && feedback.type === 'incorrect') {
      window.addEventListener('keydown', handleKeyDown)
      return () => window.removeEventListener('keydown', handleKeyDown)
    }
  }, [feedback])

  // 앱 시작 시 토큰 확인 및 자동 로그인
  useEffect(() => {
    const checkAuth = async () => {
      const token = localStorage.getItem('accessToken')
      if (token) {
        try {
          const response = await fetch(`${API_BASE}/auth/me`, {
            headers: { 'Authorization': `Bearer ${token}` }
          })
          if (response.ok) {
            const data = await response.json()
            setUserId(data.user.id)
            setUserName(data.user.username)
            setUserEmail(data.user.email)
            setIsAdmin(data.user.isAdmin)
            setUserRole(data.user.role || '')
            setIsVerified(true)
            // 단어장 목록 가져오기
            const booksResponse = await fetch(`${API_BASE}/books`)
            const booksData = await booksResponse.json()
            setBooks(booksData.books || [])
          } else {
            // 토큰 만료 시 갱신 시도
            const refreshed = await refreshAccessToken()
            if (!refreshed) {
              handleLogout()
            }
          }
        } catch (error) {
          console.error('Auth check error:', error)
        }
      }
    }
    checkAuth()
  }, [])

  // Access Token 갱신
  const refreshAccessToken = async () => {
    const storedRefreshToken = localStorage.getItem('refreshToken')
    if (!storedRefreshToken) return false

    try {
      const response = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: storedRefreshToken })
      })

      if (response.ok) {
        const data = await response.json()
        localStorage.setItem('accessToken', data.accessToken)
        localStorage.setItem('refreshToken', data.refreshToken)
        setAccessToken(data.accessToken)
        setRefreshToken(data.refreshToken)
        return true
      }
      return false
    } catch (error) {
      console.error('Token refresh error:', error)
      return false
    }
  }

  // 현재 표시할 단어
  const currentWords = isRetryMode ? retryWords : words
  const currentIndex = isRetryMode ? retryIndex : currentWordIndex
  const currentWord = currentWords[currentIndex]

  // 로그인
  const handleLogin = async () => {
    if (!userEmail.trim() || !userPassword) {
      setVerifyError('이메일과 비밀번호를 입력해주세요')
      return
    }

    try {
      const response = await fetch(`${API_BASE}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          email: userEmail.trim(), 
          password: userPassword 
        })
      })

      const data = await response.json()

      if (response.ok && data.success) {
        // 토큰 저장
        localStorage.setItem('accessToken', data.accessToken)
        localStorage.setItem('refreshToken', data.refreshToken)
        setAccessToken(data.accessToken)
        setRefreshToken(data.refreshToken)
        
        // 사용자 정보 설정
        setUserId(data.user.id)
        setUserName(data.user.username)
        setIsAdmin(data.user.isAdmin)
        setUserRole(data.user.role || '')
        setIsVerified(true)
        setVerifyError('')
        setUserPassword('')
        
        // 단어장 목록 가져오기
        const booksResponse = await fetch(`${API_BASE}/books`)
        const booksData = await booksResponse.json()
        setBooks(booksData.books || [])
      } else {
        setVerifyError(data.error || '로그인에 실패했습니다')
      }
    } catch (error) {
      console.error('Login error:', error)
      setVerifyError('서버 연결에 실패했습니다')
    }
  }

  // 회원가입
  const handleRegister = async () => {
    if (!userName.trim() || !userEmail.trim() || !userPassword) {
      setVerifyError('이름, 이메일, 비밀번호를 모두 입력해주세요')
      return
    }

    if (userPassword.length < 4) {
      setVerifyError('비밀번호는 최소 4자 이상이어야 합니다')
      return
    }

    const teacherEmail = teacherEmailInput.trim()
    if (signupRole === 'student' && teacherEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(teacherEmail)) {
      setVerifyError('올바른 선생님 이메일 형식을 입력해주세요')
      return
    }

    try {
      const response = await fetch(`${API_BASE}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          username: userName.trim(),
          email: userEmail.trim(), 
          password: userPassword,
          role: signupRole,
          teacherEmail: signupRole === 'student' ? teacherEmail : null
        })
      })

      const data = await response.json()

      if (response.ok && data.success) {
        // 토큰 저장
        localStorage.setItem('accessToken', data.accessToken)
        localStorage.setItem('refreshToken', data.refreshToken)
        setAccessToken(data.accessToken)
        setRefreshToken(data.refreshToken)
        
        // 사용자 정보 설정
        setUserId(data.user.id)
        setUserName(data.user.username)
        setIsAdmin(data.user.isAdmin)
        setUserRole(data.user.role || '')
        setIsVerified(true)
        setVerifyError('')
        setUserPassword('')
        setTeacherEmailInput('')
        
        // 단어장 목록 가져오기
        const booksResponse = await fetch(`${API_BASE}/books`)
        const booksData = await booksResponse.json()
        setBooks(booksData.books || [])
      } else {
        setVerifyError(data.error || '회원가입에 실패했습니다')
      }
    } catch (error) {
      console.error('Register error:', error)
      setVerifyError('서버 연결에 실패했습니다')
    }
  }

  // Enter 키로 인증
  const handleAuthKeyPress = (e) => {
    if (e.key === 'Enter') {
      if (authMode === 'login') {
        handleLogin()
      } else {
        handleRegister()
      }
    }
  }

  // 단어장 선택 시 단원 목록 조회
  const handleBookSelect = async (bookName) => {
    setSelectedBook(bookName)
    setShowBookDropdown(false)
    setSelectedUnit('')
    setIsQuizStarted(false)
    setWords([])

    try {
      const response = await fetch(`${API_BASE}/books/${encodeURIComponent(bookName)}/units`)
      const data = await response.json()
      setUnits(data.units)
    } catch (error) {
      console.error('Fetch units error:', error)
    }
  }

  // 단원 선택 시 단어 목록 조회 및 퀴즈 시작
  const handleUnitSelect = async (unit) => {
    setSelectedUnit(unit)
    setShowUnitDropdown(false)

    try {
      const response = await fetch(
        `${API_BASE}/books/${encodeURIComponent(selectedBook)}/units/${encodeURIComponent(unit)}/words`
      )
      const data = await response.json()
      setWords(data.words)
      setCurrentWordIndex(0)
      setIsQuizStarted(true)
      setIsQuizFinished(false)
      setRound(1)
      setWrongWordsInRound([])
      setIsRetryMode(false)
      setRetryWords([])
      setRetryIndex(0)
      setFeedback(null)
      setUserAnswer('')
    } catch (error) {
      console.error('Fetch words error:', error)
    }
  }

  // 문제 단어 가져오기
  const getQuestionWord = () => {
    if (!currentWord) return ''
    return practiceMode === 'english' ? currentWord.english : currentWord.korean
  }

  // 정답 확인
  const checkAnswer = async () => {
    if (!userAnswer.trim() || !currentWord || feedback) return

    try {
      const response = await fetch(`${API_BASE}/quiz/check`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId,
          wordId: currentWord.id,
          userAnswer: userAnswer.trim(),
          practiceMode,
          koreanAnswerType,
          bookName: selectedBook,
          unit: selectedUnit,
          round,
          unitReviewCount: 0
        })
      })
      const data = await response.json()

      // 정답/오답 상관없이 영어 단어 발음
      speakEnglish(currentWord.english)

      if (data.correct) {
        setFeedback({ type: 'correct', message: '정답입니다! 🎉' })
        // 정답일 경우 즉시 다음 문제로 이동
        setTimeout(() => {
          moveToNextWord()
          answerInputRef.current?.focus()
        }, 0)
      } else {
        setFeedback({ type: 'incorrect', message: `오답입니다. 정답: ${data.correctAnswer}`, hint: 'Enter 키를 눌러 계속하세요' })
        // 현재 라운드의 틀린 단어 목록에 추가
        if (!wrongWordsInRound.find(w => w.id === currentWord.id)) {
          setWrongWordsInRound(prev => [...prev, currentWord])
        }
        // 오답일 경우 사용자가 Enter 키를 누를 때까지 대기 (handleAnswerKeyPress에서 처리)
      }
    } catch (error) {
      console.error('Check answer error:', error)
      setFeedback({ type: 'incorrect', message: '서버 오류가 발생했습니다' })
    }
  }

  // 다음 단어로 이동
  const moveToNextWord = () => {
    setUserAnswer('')
    setFeedback(null)

    if (isRetryMode) {
      if (retryIndex < retryWords.length - 1) {
        setRetryIndex(prev => prev + 1)
      } else {
        // 재시도 라운드 종료
        if (wrongWordsInRound.length === 0) {
          // 모두 맞춤
          setIsQuizFinished(true)
          setIsRetryMode(false)
        } else {
          // 아직 틀린 것이 있음 - 버튼으로 다시 시작
          setIsQuizFinished(true)
        }
      }
    } else {
      if (currentWordIndex < words.length - 1) {
        setCurrentWordIndex(prev => prev + 1)
      } else {
        // 첫 라운드 종료
        setIsQuizFinished(true)
      }
    }
  }

  // Enter 키로 정답 제출 또는 오답 확인 후 다음으로 이동
  const handleAnswerKeyPress = (e) => {
    if (e.key === 'Enter') {
      // 오답 피드백 상태일 때 Enter를 누르면 다음 문제로 이동
      if (feedback && feedback.type === 'incorrect') {
        moveToNextWord()
        answerInputRef.current?.focus()
        return
      }
      // 피드백이 없을 때만 정답 체크
      if (!feedback) {
        checkAnswer()
      }
    }
  }

  // 틀린 것만 다시하기
  const handleRetryWrong = async () => {
    if (wrongWordsInRound.length === 0) {
      alert('🎉 모든 단어를 맞추셨습니다!')
      return
    }

    // 라운드 증가
    try {
      const response = await fetch(`${API_BASE}/progress/${userId}/next-round`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookName: selectedBook,
          unit: selectedUnit
        })
      })
      const data = await response.json()
      setRound(data.newRound)
    } catch (error) {
      console.error('Next round error:', error)
    }

    // 틀린 단어로 재시도 시작
    setIsRetryMode(true)
    setRetryWords([...wrongWordsInRound])
    setRetryIndex(0)
    setWrongWordsInRound([])
    setIsQuizFinished(false)
    setUserAnswer('')
    setFeedback(null)
  }

  // 처음부터 다시하기
  const handleRestart = () => {
    setCurrentWordIndex(0)
    setIsQuizFinished(false)
    setRound(1)
    setWrongWordsInRound([])
    setIsRetryMode(false)
    setRetryWords([])
    setRetryIndex(0)
    setFeedback(null)
    setUserAnswer('')
  }

  // 플레이스홀더 텍스트
  const getPlaceholder = () => {
    return practiceMode === 'english' ? '한국어_의미' : '영어_의미'
  }

  // 한국어 힌트 생성 (글자 수만큼 별표 표시)
  const getKoreanHint = () => {
    if (!currentWord || practiceMode !== 'english') return ''
    const korean = currentWord.korean
    // 한글만 별표로 변환하고, 나머지 문자(공백, 쉼표 등)는 그대로 유지
    return korean.split('').map(char => /[가-힣ㄱ-ㅎㅏ-ㅣ]/.test(char) ? '*' : char).join('')
  }

  // 미국식 영어 음성 저장
  const [usVoice, setUsVoice] = useState(null)

  // 음성 목록 로드 및 미국식 음성 선택
  useEffect(() => {
    if ('speechSynthesis' in window) {
      const loadVoices = () => {
        const voices = window.speechSynthesis.getVoices()
        // 미국식 영어 음성 찾기 (우선순위: en-US > en)
        const usEnglishVoice = voices.find(voice => voice.lang === 'en-US') ||
                               voices.find(voice => voice.lang.startsWith('en-US')) ||
                               voices.find(voice => voice.lang === 'en-GB') ||
                               voices.find(voice => voice.lang.startsWith('en'))
        if (usEnglishVoice) {
          setUsVoice(usEnglishVoice)
        }
      }
      
      // 음성 목록이 비동기로 로드되는 경우를 위해
      window.speechSynthesis.onvoiceschanged = loadVoices
      // 초기 로드
      loadVoices()
    }
  }, [])

  // 영어 단어 미국식 발음으로 읽기 (TTS)
  const speakEnglish = (text) => {
    if ('speechSynthesis' in window) {
      // 이전 발화 중지
      window.speechSynthesis.cancel()
      
      const utterance = new SpeechSynthesisUtterance(text)
      utterance.lang = 'en-US' // 미국식 영어
      utterance.rate = 0.9 // 약간 느리게
      utterance.pitch = 1
      utterance.volume = 1
      
      // 미리 로드된 미국식 음성 사용
      if (usVoice) {
        utterance.voice = usVoice
      } else {
        // 음성이 아직 로드되지 않은 경우 다시 찾기
        const voices = window.speechSynthesis.getVoices()
        const englishVoice = voices.find(v => v.lang === 'en-US') ||
                            voices.find(v => v.lang.startsWith('en-US')) ||
                            voices.find(v => v.lang.startsWith('en'))
        if (englishVoice) {
          utterance.voice = englishVoice
        }
      }
      
      window.speechSynthesis.speak(utterance)
    }
  }

  // 로그아웃
  const handleLogout = async () => {
    // 서버에 로그아웃 요청 (토큰이 있으면)
    const token = localStorage.getItem('accessToken')
    if (token) {
      try {
        await fetch(`${API_BASE}/auth/logout`, {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${token}` }
        })
      } catch (error) {
        console.error('Logout error:', error)
      }
    }
    
    // 로컬 상태 초기화
    localStorage.removeItem('accessToken')
    localStorage.removeItem('refreshToken')
    setAccessToken('')
    setRefreshToken('')
    setIsVerified(false)
    setUserId(null)
    setUserName('')
    setUserEmail('')
    setUserPassword('')
    setIsAdmin(false)
    setUserRole('')
    setBooks([])
    setSelectedBook('')
    setUnits([])
    setSelectedUnit('')
    setWords([])
    setIsQuizStarted(false)
    setIsQuizFinished(false)
    setAuthMode('login')
  }

  // ===== 수행 확인 관련 =====
  
  const isTeacher = userRole === 'teacher'
  const canViewOthers = isAdmin || isTeacher

  // 사용자 목록 조회 (관리자: 전체, 선생님: 본인 학생)
  useEffect(() => {
    if (activeTab === 'review' && userId && canViewOthers) {
      fetchAllUsers(userId)
    }
  }, [activeTab, canViewOthers, userId])

  const fetchAllUsers = async (requesterId) => {
    try {
      const response = await fetch(`${API_BASE}/users?requesterId=${requesterId}`)
      const data = await response.json()
      setAllUsers(data.users || [])
    } catch (error) {
      console.error('Fetch users error:', error)
    }
  }

  // 수행 기록 조회
  const fetchProgress = async () => {
    if (!userId) return // 로그인하지 않은 경우 조회하지 않음
    
    setIsLoadingProgress(true)
    try {
      const params = new URLSearchParams()
      params.append('requesterId', userId) // 요청자 ID (권한 체크용)
      if (canViewOthers && selectedUserId) params.append('userId', selectedUserId)
      if (selectedDate) params.append('date', selectedDate)

      const response = await fetch(`${API_BASE}/progress?${params}`)
      const data = await response.json()
      setProgressRecords(data.records)
      setProgressStats(data.stats)
    } catch (error) {
      console.error('Fetch progress error:', error)
    } finally {
      setIsLoadingProgress(false)
    }
  }

  useEffect(() => {
    if (activeTab === 'review' && userId) {
      if (reviewSubTab === 'words') {
        fetchProgress()
      } else if (reviewSubTab === 'grammar') {
        fetchGrammarProgress()
      } else if (reviewSubTab === 'blocks') {
        fetchBlocksProgress()
      } else if (reviewSubTab === 'webbook') {
        fetchWebbookProgress()
      }
    }
  }, [activeTab, selectedUserId, selectedDate, userId, canViewOthers, reviewSubTab])

  // 블럭영작 수행 기록 조회
  const fetchBlocksProgress = async () => {
    if (!userId) return

    setIsLoadingBlocksProgress(true)
    try {
      const params = new URLSearchParams()
      params.append('requesterId', userId)
      if (canViewOthers && selectedUserId) params.append('userId', selectedUserId)
      if (selectedDate) params.append('date', selectedDate)

      const response = await fetch(`${API_BASE}/blocks/progress?${params}`)
      const data = await response.json()
      setBlocksProgressRecords(data.records || [])
      setBlocksProgressStats(data.stats)
    } catch (error) {
      console.error('Fetch blocks progress error:', error)
    } finally {
      setIsLoadingBlocksProgress(false)
    }
  }

  // web book 수행 기록 조회
  const fetchWebbookProgress = async () => {
    if (!userId) return

    setIsLoadingWebbookProgress(true)
    try {
      const params = new URLSearchParams()
      params.append('requesterId', userId)
      if (canViewOthers && selectedUserId) params.append('userId', selectedUserId)
      if (selectedDate) params.append('date', selectedDate)

      const response = await fetch(`${API_BASE}/spoken/progress?${params}`)
      const data = await response.json()
      setWebbookProgressRecords(data.records || [])
      setWebbookProgressStats(data.stats)
    } catch (error) {
      console.error('Fetch webbook progress error:', error)
    } finally {
      setIsLoadingWebbookProgress(false)
    }
  }

  // 문법 수행 기록 조회
  const fetchGrammarProgress = async () => {
    if (!userId) return
    
    setIsLoadingGrammarProgress(true)
    try {
      const params = new URLSearchParams()
      params.append('requesterId', userId)
      if (canViewOthers && selectedUserId) params.append('userId', selectedUserId)
      if (selectedDate) params.append('date', selectedDate)

      const response = await fetch(`${API_BASE}/grammar/progress?${params}`)
      const data = await response.json()
      setGrammarProgressRecords(data.records || [])
      setGrammarProgressStats(data.stats)
    } catch (error) {
      console.error('Fetch grammar progress error:', error)
    } finally {
      setIsLoadingGrammarProgress(false)
    }
  }

  // 날짜 포맷팅
  const formatDate = (dateString) => {
    const date = new Date(dateString)
    return date.toLocaleString('ko-KR', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    })
  }

  // ===== 관리자 페이지 관련 =====

  // 관리자 페이지 데이터 로드
  useEffect(() => {
    if (activeTab === 'admin' && isAdmin && userId) {
      fetchAdminUsers()
      fetchAdminStats()
      fetchAdminBooks()
      fetchAdminGrammar()
      fetchAdminBlockwriting()
      fetchAdminWebbooks()
      fetchAdminExamQuestions()
      fetchAdminExamPapers()
      fetchAdminQuestionTypeSamples()
    }
  }, [activeTab, isAdmin, userId])

  // 관리자용 사용자 목록 조회
  const fetchAdminUsers = async () => {
    setIsLoadingAdmin(true)
    try {
      const response = await fetch(`${API_BASE}/admin/users?adminId=${userId}`)
      const data = await response.json()
      if (data.users) {
        setAdminUsers(data.users)
      }
    } catch (error) {
      console.error('Fetch admin users error:', error)
    } finally {
      setIsLoadingAdmin(false)
    }
  }

  // 관리자용 통계 조회
  const fetchAdminStats = async () => {
    try {
      const response = await fetch(`${API_BASE}/admin/stats?adminId=${userId}`)
      const data = await response.json()
      setAdminStats(data)
    } catch (error) {
      console.error('Fetch admin stats error:', error)
    }
  }

  // 새 사용자 추가
  const handleAddUser = async () => {
    if (!newUserName.trim()) {
      setAdminError('사용자 이름을 입력해주세요')
      return
    }

    try {
      const response = await fetch(`${API_BASE}/admin/users`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          adminId: userId,
          username: newUserName.trim(),
          isAdmin: newUserIsAdmin
        })
      })
      const data = await response.json()

      if (data.success) {
        setNewUserName('')
        setNewUserIsAdmin(false)
        setAdminError('')
        fetchAdminUsers()
      } else {
        setAdminError(data.error || '사용자 추가에 실패했습니다')
      }
    } catch (error) {
      console.error('Add user error:', error)
      setAdminError('서버 오류가 발생했습니다')
    }
  }

  // 사용자 삭제
  const handleDeleteUser = async (targetUserId, username) => {
    if (!confirm(`"${username}" 사용자를 삭제하시겠습니까?\n모든 학습 기록도 함께 삭제됩니다.`)) {
      return
    }

    try {
      const response = await fetch(`${API_BASE}/admin/users/${targetUserId}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ adminId: userId })
      })
      const data = await response.json()

      if (data.success) {
        fetchAdminUsers()
      } else {
        alert(data.error || '삭제에 실패했습니다')
      }
    } catch (error) {
      console.error('Delete user error:', error)
      alert('서버 오류가 발생했습니다')
    }
  }

  // 관리자 권한 토글
  const handleToggleAdmin = async (targetUserId) => {
    try {
      const response = await fetch(`${API_BASE}/admin/users/${targetUserId}/toggle-admin`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ adminId: userId })
      })
      const data = await response.json()

      if (data.success) {
        fetchAdminUsers()
      } else {
        alert(data.error || '권한 변경에 실패했습니다')
      }
    } catch (error) {
      console.error('Toggle admin error:', error)
      alert('서버 오류가 발생했습니다')
    }
  }

  // 날짜만 포맷팅
  const formatDateOnly = (dateString) => {
    const date = new Date(dateString)
    return date.toLocaleDateString('ko-KR', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    })
  }

  // ===== 문법 익히기 관련 =====

  // 문법 익히기 탭 활성화 시 분류1 목록 조회
  useEffect(() => {
    if (activeTab === 'grammar' && isVerified) {
      fetchGrammarCategory1()
    }
  }, [activeTab, isVerified])

  // 문법 정답 입력창 자동 포커스
  useEffect(() => {
    if (grammarFeedback === null && isGrammarQuizStarted && !isGrammarQuizFinished) {
      grammarAnswerInputRef.current?.focus()
    }
  }, [grammarFeedback, isGrammarQuizStarted, isGrammarQuizFinished])

  // 오답 모달에서 Enter 키 처리
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Enter' && showGrammarModal) {
        closeGrammarModal()
      }
    }

    if (showGrammarModal) {
      window.addEventListener('keydown', handleKeyDown)
      return () => window.removeEventListener('keydown', handleKeyDown)
    }
  }, [showGrammarModal])

  // 분류1 목록 조회
  const fetchGrammarCategory1 = async () => {
    try {
      const response = await fetch(`${API_BASE}/grammar/category1`)
      const data = await response.json()
      setGrammarCategory1List(data.category1List || [])
    } catch (error) {
      console.error('Error fetching category1:', error)
    }
  }

  // 분류1 선택 시 분류2 목록 조회
  const handleGrammarCategory1Select = async (category1) => {
    setSelectedGrammarCategory1(category1)
    setShowGrammarCategory1Dropdown(false)
    // 하위 선택 초기화
    setSelectedGrammarCategory2('')
    setGrammarCategory2List([])
    setSelectedGrammarLevel('')
    setGrammarLevelList([])
    setSelectedGrammarInstruction('')
    setGrammarInstructionList([])
    setGrammarQuestions([])
    setIsGrammarQuizStarted(false)

    try {
      const response = await fetch(`${API_BASE}/grammar/category2?category1=${encodeURIComponent(category1)}`)
      const data = await response.json()
      setGrammarCategory2List(data.category2List || [])
    } catch (error) {
      console.error('Error fetching category2:', error)
    }
  }

  // 분류2 선택 시 수준 목록 조회
  const handleGrammarCategory2Select = async (category2) => {
    setSelectedGrammarCategory2(category2)
    setShowGrammarCategory2Dropdown(false)
    // 하위 선택 초기화
    setSelectedGrammarLevel('')
    setGrammarLevelList([])
    setSelectedGrammarInstruction('')
    setGrammarInstructionList([])
    setGrammarQuestions([])
    setIsGrammarQuizStarted(false)

    try {
      const response = await fetch(
        `${API_BASE}/grammar/levels?category1=${encodeURIComponent(selectedGrammarCategory1)}&category2=${encodeURIComponent(category2)}`
      )
      const data = await response.json()
      setGrammarLevelList(data.levelList || [])
    } catch (error) {
      console.error('Error fetching levels:', error)
    }
  }

  // 수준 선택 시 지시사항 목록 조회
  const handleGrammarLevelSelect = async (level) => {
    setSelectedGrammarLevel(level)
    setShowGrammarLevelDropdown(false)
    // 하위 선택 초기화
    setSelectedGrammarInstruction('')
    setGrammarInstructionList([])
    setGrammarQuestions([])
    setIsGrammarQuizStarted(false)

    try {
      const response = await fetch(
        `${API_BASE}/grammar/instructions?category1=${encodeURIComponent(selectedGrammarCategory1)}&category2=${encodeURIComponent(selectedGrammarCategory2)}&level=${encodeURIComponent(level)}`
      )
      const data = await response.json()
      setGrammarInstructionList(data.instructionList || [])
    } catch (error) {
      console.error('Error fetching instructions:', error)
    }
  }

  // 지시사항 선택 시 문제 목록 조회 및 학습 시작
  const handleGrammarInstructionSelect = async (instruction) => {
    setSelectedGrammarInstruction(instruction)
    setShowGrammarInstructionDropdown(false)

    try {
      const response = await fetch(
        `${API_BASE}/grammar/questions?category1=${encodeURIComponent(selectedGrammarCategory1)}&category2=${encodeURIComponent(selectedGrammarCategory2)}&level=${encodeURIComponent(selectedGrammarLevel)}&instruction=${encodeURIComponent(instruction)}`
      )
      const data = await response.json()
      const questions = data.questions || []
      setGrammarQuestions(questions)
      setCurrentGrammarQuestionIndex(0)
      setGrammarAnswer('')
      setGrammarFeedback(null)
      setIsGrammarQuizStarted(questions.length > 0)
      setIsGrammarQuizFinished(false)
      // 라운드 및 틀린 문제 초기화
      setGrammarRound(1)
      setWrongGrammarQuestionsInRound([])
      setIsGrammarRetryMode(false)
      setGrammarRetryQuestions([])
      setGrammarRetryIndex(0)
    } catch (error) {
      console.error('Error fetching questions:', error)
    }
  }

  // 현재 문법 문제 (재시도 모드 지원)
  const currentGrammarQuestions = isGrammarRetryMode ? grammarRetryQuestions : grammarQuestions
  const currentGrammarIndex = isGrammarRetryMode ? grammarRetryIndex : currentGrammarQuestionIndex
  const currentGrammarQuestion = currentGrammarQuestions[currentGrammarIndex]

  // 문법 정답 확인
  const checkGrammarAnswer = async () => {
    if (!grammarAnswer.trim() || !currentGrammarQuestion || grammarFeedback) return

    try {
      const response = await fetch(`${API_BASE}/grammar/check`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId,
          questionId: currentGrammarQuestion.id,
          userAnswer: grammarAnswer.trim(),
          category1: selectedGrammarCategory1,
          category2: selectedGrammarCategory2,
          level: selectedGrammarLevel,
          instruction: selectedGrammarInstruction,
          round: grammarRound
        })
      })
      const data = await response.json()

      // 정답/오답 상관없이 정답을 미국식 발음으로 읽어줌
      speakEnglish(data.correctAnswer)

      if (data.correct) {
        setGrammarFeedback({ type: 'correct', message: '정답입니다!' })
        // 정답일 경우 다음 문제로 이동
        setTimeout(() => {
          moveToNextGrammarQuestion()
          grammarAnswerInputRef.current?.focus()
        }, 0)
      } else {
        // 오답일 경우 모달로 정답 표시
        setGrammarModalContent({ correctAnswer: data.correctAnswer })
        setShowGrammarModal(true)
        setGrammarFeedback({ type: 'incorrect', message: `오답입니다.` })
        // 현재 라운드의 틀린 문제 목록에 추가
        if (!wrongGrammarQuestionsInRound.find(q => q.id === currentGrammarQuestion.id)) {
          setWrongGrammarQuestionsInRound(prev => [...prev, currentGrammarQuestion])
        }
      }
    } catch (error) {
      console.error('Error checking grammar answer:', error)
      setGrammarFeedback({ type: 'incorrect', message: '서버 오류가 발생했습니다' })
    }
  }

  // 다음 문법 문제로 이동
  const moveToNextGrammarQuestion = () => {
    setGrammarAnswer('')
    setGrammarFeedback(null)

    if (isGrammarRetryMode) {
      if (grammarRetryIndex < grammarRetryQuestions.length - 1) {
        setGrammarRetryIndex(prev => prev + 1)
      } else {
        // 재시도 라운드 종료
        if (wrongGrammarQuestionsInRound.length === 0) {
          // 모두 맞춤
          setIsGrammarQuizFinished(true)
          setIsGrammarRetryMode(false)
        } else {
          // 아직 틀린 것이 있음
          setIsGrammarQuizFinished(true)
        }
      }
    } else {
      if (currentGrammarQuestionIndex < grammarQuestions.length - 1) {
        setCurrentGrammarQuestionIndex(prev => prev + 1)
      } else {
        // 첫 라운드 종료
        setIsGrammarQuizFinished(true)
      }
    }
  }

  // 오답 모달 닫기 및 다음 문제로 이동
  const closeGrammarModal = () => {
    setShowGrammarModal(false)
    moveToNextGrammarQuestion()
    grammarAnswerInputRef.current?.focus()
  }

  // Enter 키로 문법 정답 제출
  const handleGrammarAnswerKeyPress = (e) => {
    if (e.key === 'Enter') {
      if (!grammarFeedback) {
        checkGrammarAnswer()
      }
    }
  }

  // 문법 학습 처음부터 다시하기
  const handleGrammarRestart = () => {
    setCurrentGrammarQuestionIndex(0)
    setGrammarAnswer('')
    setGrammarFeedback(null)
    setIsGrammarQuizFinished(false)
    setGrammarRound(1)
    setWrongGrammarQuestionsInRound([])
    setIsGrammarRetryMode(false)
    setGrammarRetryQuestions([])
    setGrammarRetryIndex(0)
  }

  // 문법 틀린 것만 다시하기
  const handleGrammarRetryWrong = async () => {
    if (wrongGrammarQuestionsInRound.length === 0) {
      alert('모든 문제를 맞추셨습니다!')
      return
    }

    // 라운드 증가
    const newRound = grammarRound + 1
    setGrammarRound(newRound)

    // 틀린 문제로 재시도 시작
    setIsGrammarRetryMode(true)
    setGrammarRetryQuestions([...wrongGrammarQuestionsInRound])
    setGrammarRetryIndex(0)
    setWrongGrammarQuestionsInRound([])
    setIsGrammarQuizFinished(false)
    setGrammarAnswer('')
    setGrammarFeedback(null)
  }

  // 관리자용 단어장 목록 조회
  const fetchAdminBooks = async () => {
    try {
      const response = await fetch(`${API_BASE}/admin/books?adminId=${userId}`)
      const data = await response.json()
      if (data.books) {
        setAdminBooks(data.books)
      }
    } catch (error) {
      console.error('Fetch admin books error:', error)
    }
  }

  // 엑셀 파일 업로드
  const handleFileUpload = async () => {
    if (!uploadFile) {
      setUploadResult({ error: '파일을 선택해주세요' })
      return
    }

    setIsUploading(true)
    setUploadResult(null)

    try {
      const formData = new FormData()
      formData.append('file', uploadFile)
      formData.append('adminId', userId)

      const response = await fetch(`${API_BASE}/admin/books/upload`, {
        method: 'POST',
        body: formData
      })

      const data = await response.json()

      if (response.ok) {
        setUploadResult({
          success: true,
          message: data.message,
          insertedCount: data.insertedCount,
          skippedCount: data.skippedCount,
          errors: data.errors
        })
        setUploadFile(null)
        // 파일 input 초기화
        const fileInput = document.getElementById('excel-file-input')
        if (fileInput) fileInput.value = ''
        // 단어장 목록 새로고침
        fetchAdminBooks()
        // 책 목록도 새로고침 (퀴즈에서 사용)
        const booksResponse = await fetch(`${API_BASE}/books`)
        const booksData = await booksResponse.json()
        setBooks(booksData.books || [])
      } else {
        setUploadResult({ error: data.error || '업로드에 실패했습니다', hint: data.hint })
      }
    } catch (error) {
      console.error('Upload error:', error)
      setUploadResult({ error: '서버 연결에 실패했습니다' })
    } finally {
      setIsUploading(false)
    }
  }

  // 단어장 삭제
  const handleDeleteBook = async (bookName) => {
    if (!confirm(`"${bookName}" 단어장을 삭제하시겠습니까?\n모든 단어가 삭제됩니다.`)) {
      return
    }

    try {
      const response = await fetch(`${API_BASE}/admin/books/${encodeURIComponent(bookName)}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ adminId: userId })
      })
      const data = await response.json()

      if (data.success) {
        fetchAdminBooks()
        // 책 목록도 새로고침
        const booksResponse = await fetch(`${API_BASE}/books`)
        const booksData = await booksResponse.json()
        setBooks(booksData.books || [])
      } else {
        alert(data.error || '삭제에 실패했습니다')
      }
    } catch (error) {
      console.error('Delete book error:', error)
      alert('서버 오류가 발생했습니다')
    }
  }

  // 관리자용 문법 목록 조회
  const fetchAdminGrammar = async () => {
    try {
      const response = await fetch(`${API_BASE}/admin/grammar?adminId=${userId}`)
      const data = await response.json()
      if (data.grammar) {
        setAdminGrammar(data.grammar)
      }
    } catch (error) {
      console.error('Fetch admin grammar error:', error)
    }
  }

  // 문법 엑셀 파일 업로드
  const handleGrammarFileUpload = async () => {
    if (!grammarUploadFile) {
      setGrammarUploadResult({ error: '파일을 선택해주세요' })
      return
    }

    setIsGrammarUploading(true)
    setGrammarUploadResult(null)

    try {
      const formData = new FormData()
      formData.append('file', grammarUploadFile)
      formData.append('adminId', userId)

      const response = await fetch(`${API_BASE}/admin/grammar/upload`, {
        method: 'POST',
        body: formData
      })

      const data = await response.json()

      if (response.ok) {
        setGrammarUploadResult({
          success: true,
          message: data.message,
          insertedCount: data.insertedCount,
          skippedCount: data.skippedCount,
          errors: data.errors
        })
        setGrammarUploadFile(null)
        // 파일 input 초기화
        const fileInput = document.getElementById('grammar-excel-file-input')
        if (fileInput) fileInput.value = ''
        // 문법 목록 새로고침
        fetchAdminGrammar()
      } else {
        setGrammarUploadResult({ error: data.error || '업로드에 실패했습니다', hint: data.hint })
      }
    } catch (error) {
      console.error('Grammar upload error:', error)
      setGrammarUploadResult({ error: '서버 연결에 실패했습니다' })
    } finally {
      setIsGrammarUploading(false)
    }
  }

  // 문법 분류 삭제
  const handleDeleteGrammar = async (category1) => {
    if (!confirm(`"${category1}" 분류를 삭제하시겠습니까?\n해당 분류의 모든 문법 문제가 삭제됩니다.`)) {
      return
    }

    try {
      const response = await fetch(`${API_BASE}/admin/grammar/${encodeURIComponent(category1)}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ adminId: userId })
      })
      const data = await response.json()

      if (data.success) {
        fetchAdminGrammar()
      } else {
        alert(data.error || '삭제에 실패했습니다')
      }
    } catch (error) {
      console.error('Delete grammar error:', error)
      alert('서버 오류가 발생했습니다')
    }
  }

  // 관리자용 블럭영작 목록 조회
  const fetchAdminBlockwriting = async () => {
    try {
      const response = await fetch(`${API_BASE}/blocks`)
      const data = await response.json()
      if (data.blocks) {
        setAdminBlockwriting(data.blocks)
      }
    } catch (error) {
      console.error('Fetch admin blockwriting error:', error)
    }
  }

  // 블럭영작 엑셀 파일 업로드
  const handleBlockwritingFileUpload = async () => {
    if (!blockwritingUploadFile) {
      setBlockwritingUploadResult({ error: '파일을 선택해주세요' })
      return
    }

    setIsBlockwritingUploading(true)
    setBlockwritingUploadResult(null)

    try {
      // 엑셀 파일 읽기
      const reader = new FileReader()
      reader.onload = async (e) => {
        try {
          const XLSX = await import('xlsx')
          const data = new Uint8Array(e.target.result)
          const workbook = XLSX.read(data, { type: 'array' })
          const sheetName = workbook.SheetNames[0]
          const worksheet = workbook.Sheets[sheetName]
          const jsonData = XLSX.utils.sheet_to_json(worksheet)

          // 컬럼명 매핑
          const mappedData = jsonData.map(row => ({
            book: row.book || row.Book || row['교재'] || '',
            lesson: row.lesson || row.Lesson || row['레슨'] || '',
            sentence_number: row.sentence_number || row['sentence_number'] || row['문장번호'] || null,
            english: row.english || row.English || row['영어'] || '',
            korean_blocks: row.korean_blocks || row['korean_blocks'] || row['한글블럭'] || '',
            korean_full: row.korean_full || row['korean_full'] || row['한글전체'] || ''
          }))

          // 서버로 전송
          const response = await fetch(`${API_BASE}/blocks/upload`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ data: mappedData })
          })

          const result = await response.json()

          if (response.ok) {
            setBlockwritingUploadResult({
              success: true,
              message: result.message
            })
            setBlockwritingUploadFile(null)
            const fileInput = document.querySelector('.admin-blockwriting .file-input')
            if (fileInput) fileInput.value = ''
            fetchAdminBlockwriting()
          } else {
            setBlockwritingUploadResult({ error: result.error || '업로드에 실패했습니다' })
          }
        } catch (parseError) {
          console.error('Excel parse error:', parseError)
          setBlockwritingUploadResult({ error: '엑셀 파일 파싱에 실패했습니다' })
        }
        setIsBlockwritingUploading(false)
      }
      reader.readAsArrayBuffer(blockwritingUploadFile)
    } catch (error) {
      console.error('Blockwriting upload error:', error)
      setBlockwritingUploadResult({ error: '서버 연결에 실패했습니다' })
      setIsBlockwritingUploading(false)
    }
  }

  // 블럭영작 문제 삭제
  const handleDeleteBlockwriting = async (id) => {
    if (!confirm('이 블럭영작 문제를 삭제하시겠습니까?')) {
      return
    }

    try {
      const response = await fetch(`${API_BASE}/blocks/${id}`, {
        method: 'DELETE'
      })
      const data = await response.json()

      if (data.success) {
        fetchAdminBlockwriting()
      } else {
        alert(data.error || '삭제에 실패했습니다')
      }
    } catch (error) {
      console.error('Delete blockwriting error:', error)
      alert('서버 오류가 발생했습니다')
    }
  }

  // 블럭영작 전체 삭제
  const handleDeleteAllBlockwriting = async () => {
    if (!confirm('모든 블럭영작 문제를 삭제하시겠습니까?\n이 작업은 되돌릴 수 없습니다.')) {
      return
    }

    try {
      const response = await fetch(`${API_BASE}/blocks`, {
        method: 'DELETE'
      })
      const data = await response.json()

      if (data.success) {
        fetchAdminBlockwriting()
      } else {
        alert(data.error || '삭제에 실패했습니다')
      }
    } catch (error) {
      console.error('Delete all blockwriting error:', error)
      alert('서버 오류가 발생했습니다')
    }
  }

  // 관리자용 webbook(spoken_sentence) 목록
  const fetchAdminWebbooks = async () => {
    try {
      const response = await fetch(`${API_BASE}/admin/spoken-sentences?adminId=${userId}`)
      const data = await response.json()
      if (data.webbooks) {
        setAdminWebbooks(data.webbooks)
      }
    } catch (error) {
      console.error('Fetch admin webbooks error:', error)
    }
  }

  // webbook 엑셀 업로드
  const handleWebbookFileUpload = async () => {
    if (!webbookUploadFile) {
      setWebbookUploadResult({ error: '파일을 선택해주세요' })
      return
    }

    setIsWebbookUploading(true)
    setWebbookUploadResult(null)

    try {
      const formData = new FormData()
      formData.append('file', webbookUploadFile)
      formData.append('adminId', userId)

      const response = await fetch(`${API_BASE}/admin/spoken-sentences/upload`, {
        method: 'POST',
        body: formData
      })

      const data = await response.json()

      if (response.ok) {
        setWebbookUploadResult({
          success: true,
          message: data.message,
          insertedCount: data.insertedCount,
          skippedCount: data.skippedCount,
          errors: data.errors
        })
        setWebbookUploadFile(null)
        const fileInput = document.getElementById('webbook-excel-file-input')
        if (fileInput) fileInput.value = ''
        fetchAdminWebbooks()
      } else {
        setWebbookUploadResult({ error: data.error || '업로드에 실패했습니다', hint: data.hint })
      }
    } catch (error) {
      console.error('Webbook upload error:', error)
      setWebbookUploadResult({ error: '서버 연결에 실패했습니다' })
    } finally {
      setIsWebbookUploading(false)
    }
  }

  // 관리자용 문제만들기(exam_questions) 목록
  const fetchAdminExamQuestions = async () => {
    try {
      const response = await fetch(`${API_BASE}/admin/exam-questions?adminId=${userId}`)
      const data = await response.json()
      if (data.examQuestions) {
        setAdminExamQuestions(data.examQuestions)
      }
    } catch (error) {
      console.error('Fetch admin exam questions error:', error)
    }
  }

  // 문제만들기 엑셀 업로드
  const handleExamQuestionFileUpload = async () => {
    if (!examQuestionUploadFile) {
      setExamQuestionUploadResult({ error: '파일을 선택해주세요' })
      return
    }

    setIsExamQuestionUploading(true)
    setExamQuestionUploadResult(null)

    try {
      const formData = new FormData()
      formData.append('file', examQuestionUploadFile)
      formData.append('adminId', userId)

      const response = await fetch(`${API_BASE}/admin/exam-questions/upload`, {
        method: 'POST',
        body: formData
      })

      const data = await response.json()

      if (response.ok) {
        setExamQuestionUploadResult({
          success: true,
          message: data.message,
          insertedCount: data.insertedCount,
          skippedCount: data.skippedCount,
          errors: data.errors
        })
        setExamQuestionUploadFile(null)
        const fileInput = document.getElementById('exam-question-excel-file-input')
        if (fileInput) fileInput.value = ''
        fetchAdminExamQuestions()
      } else {
        setExamQuestionUploadResult({ error: data.error || '업로드에 실패했습니다', hint: data.hint })
      }
    } catch (error) {
      console.error('Exam question upload error:', error)
      setExamQuestionUploadResult({ error: '서버 연결에 실패했습니다' })
    } finally {
      setIsExamQuestionUploading(false)
    }
  }

  // 시험범위별 문제 삭제
  const handleDeleteExamQuestions = async (examScope) => {
    if (!confirm(`"${examScope}" 범위의 문제를 삭제하시겠습니까?\n해당 범위의 모든 문제가 삭제됩니다.`)) {
      return
    }

    try {
      const response = await fetch(`${API_BASE}/admin/exam-questions/${encodeURIComponent(examScope)}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ adminId: userId })
      })
      const data = await response.json()

      if (data.success) {
        fetchAdminExamQuestions()
      } else {
        alert(data.error || '삭제에 실패했습니다')
      }
    } catch (error) {
      console.error('Delete exam questions error:', error)
      alert('서버 오류가 발생했습니다')
    }
  }

  // 관리자용 유형 샘플(question_type_samples) 목록
  const fetchAdminQuestionTypeSamples = async () => {
    try {
      const response = await fetch(`${API_BASE}/admin/question-type-samples?adminId=${userId}`)
      const data = await response.json()
      if (data.questionTypeSamples) {
        setAdminQuestionTypeSamples(data.questionTypeSamples)
      }
    } catch (error) {
      console.error('Fetch admin question type samples error:', error)
    }
  }

  // 유형 샘플 엑셀 업로드
  const handleQuestionTypeSampleFileUpload = async () => {
    if (!questionTypeSampleUploadFile) {
      setQuestionTypeSampleUploadResult({ error: '파일을 선택해주세요' })
      return
    }

    setIsQuestionTypeSampleUploading(true)
    setQuestionTypeSampleUploadResult(null)

    try {
      const formData = new FormData()
      formData.append('file', questionTypeSampleUploadFile)
      formData.append('adminId', userId)

      const response = await fetch(`${API_BASE}/admin/question-type-samples/upload`, {
        method: 'POST',
        body: formData
      })
      const data = await response.json()

      if (response.ok) {
        setQuestionTypeSampleUploadResult({
          success: true,
          message: data.message,
          skippedCount: data.skippedCount,
          errors: data.errors
        })
        setQuestionTypeSampleUploadFile(null)
        const fileInput = document.getElementById('question-type-sample-excel-file-input')
        if (fileInput) fileInput.value = ''
        fetchAdminQuestionTypeSamples()
      } else {
        setQuestionTypeSampleUploadResult({ error: data.error || '업로드에 실패했습니다', hint: data.hint })
      }
    } catch (error) {
      console.error('Question type sample upload error:', error)
      setQuestionTypeSampleUploadResult({ error: '서버 연결에 실패했습니다' })
    } finally {
      setIsQuestionTypeSampleUploading(false)
    }
  }

  // 유형별 샘플 삭제
  const handleDeleteQuestionTypeSamples = async (questionType) => {
    if (!confirm(`"${questionType}" 유형의 샘플을 모두 삭제하시겠습니까?`)) {
      return
    }

    try {
      const response = await fetch(`${API_BASE}/admin/question-type-samples/${encodeURIComponent(questionType)}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ adminId: userId })
      })
      const data = await response.json()

      if (data.success) {
        fetchAdminQuestionTypeSamples()
      } else {
        alert(data.error || '삭제에 실패했습니다')
      }
    } catch (error) {
      console.error('Delete question type samples error:', error)
      alert('서버 오류가 발생했습니다')
    }
  }

  // 관리자용 시험지(exam_papers) 목록
  const fetchAdminExamPapers = async () => {
    try {
      const response = await fetch(`${API_BASE}/admin/exam-papers?adminId=${userId}`)
      const data = await response.json()
      if (data.examPapers) {
        setAdminExamPapers(data.examPapers)
      }
      if (data.items) {
        setAdminExamPaperItems(data.items)
      }
    } catch (error) {
      console.error('Fetch admin exam papers error:', error)
    }
  }

  // 시험지 엑셀 업로드
  const handleExamPaperFileUpload = async () => {
    if (!examPaperUploadFile) {
      setExamPaperUploadResult({ error: '파일을 선택해주세요' })
      return
    }

    setIsExamPaperUploading(true)
    setExamPaperUploadResult(null)

    try {
      const formData = new FormData()
      formData.append('file', examPaperUploadFile)
      formData.append('adminId', userId)

      const response = await fetch(`${API_BASE}/admin/exam-papers/upload`, {
        method: 'POST',
        body: formData
      })

      const data = await response.json()

      if (response.ok) {
        setExamPaperUploadResult({
          success: true,
          message: data.message,
          insertedCount: data.insertedCount,
          updatedCount: data.updatedCount,
          skippedCount: data.skippedCount,
          errors: data.errors
        })
        setExamPaperUploadFile(null)
        const fileInput = document.getElementById('exam-paper-excel-file-input')
        if (fileInput) fileInput.value = ''
        fetchAdminExamPapers()
      } else {
        setExamPaperUploadResult({ error: data.error || '업로드에 실패했습니다', hint: data.hint })
      }
    } catch (error) {
      console.error('Exam paper upload error:', error)
      setExamPaperUploadResult({ error: '서버 연결에 실패했습니다' })
    } finally {
      setIsExamPaperUploading(false)
    }
  }

  // 학교+시험별시험지+시험지id 단위 삭제
  const handleDeleteExamPaper = async (school, examSheet, paperId) => {
    const paperLabel = paperId ? ` (시험지id ${paperId})` : ''
    if (!confirm(`"${school} / ${examSheet}${paperLabel}" 시험지를 삭제하시겠습니까?\n해당 시험지의 모든 항목이 삭제됩니다.`)) {
      return
    }

    try {
      const response = await fetch(`${API_BASE}/admin/exam-papers`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ adminId: userId, school, examSheet, paperId: paperId ?? null })
      })
      const data = await response.json()

      if (data.success) {
        fetchAdminExamPapers()
      } else {
        alert(data.error || '삭제에 실패했습니다')
      }
    } catch (error) {
      console.error('Delete exam paper error:', error)
      alert('서버 오류가 발생했습니다')
    }
  }

  // webbook(교재) 삭제
  const handleDeleteWebbook = async (bookName) => {
    if (!confirm(`"${bookName}" 웹북 데이터를 삭제하시겠습니까?\n해당 교재의 모든 문장이 삭제됩니다.`)) {
      return
    }

    try {
      const response = await fetch(`${API_BASE}/admin/spoken-sentences/${encodeURIComponent(bookName)}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ adminId: userId })
      })
      const data = await response.json()

      if (data.success) {
        fetchAdminWebbooks()
      } else {
        alert(data.error || '삭제에 실패했습니다')
      }
    } catch (error) {
      console.error('Delete webbook error:', error)
      alert('서버 오류가 발생했습니다')
    }
  }

  // ===== 블럭 영작 학습 관련 =====

  // 블럭영작 정답 입력창 ref
  const blockwritingAnswerInputRef = useRef(null)
  const webbookRecognitionRef = useRef(null)
  const webbookWrongAttemptsRef = useRef([])
  const webbookAttemptNumberRef = useRef(1)
  const webbookSentenceStartedAtRef = useRef(null)

  // 블럭 영작 탭 활성화 시 책 목록 조회
  useEffect(() => {
    if (activeTab === 'blockwriting' && isVerified) {
      fetchBlockwritingBooks()
    }
  }, [activeTab, isVerified])

  useEffect(() => {
    if (activeTab === 'blockInterpret' && isVerified) {
      fetchBlockInterpretBooks()
    }
  }, [activeTab, isVerified])

  useEffect(() => () => {
    if (blockInterpretAdvanceRef.current) clearTimeout(blockInterpretAdvanceRef.current)
  }, [])

  useEffect(() => {
    const ready = blockInterpretMarks.length > 0 && blockInterpretMarks.every((mark) => mark === 'correct')
    if (ready && blockInterpretSentenceMark !== 'correct') {
      blockInterpretSentenceRef.current?.focus()
    }
  }, [blockInterpretMarks, blockInterpretSentenceMark, blockInterpretIndex])

  // 문제 만들기 탭 활성화 시 학교 목록 조회
  useEffect(() => {
    if (activeTab === 'createProblem' && isVerified) {
      fetchExamSchools()
    }
  }, [activeTab, isVerified])

  // 새로 만들기 화면이 열리면 시도, 교과서, 모의고사, 부교재 목록을 불러온다
  useEffect(() => {
    if (activeTab === 'createProblem' && isVerified && isNewExamMode) {
      fetchSchoolSido()
      fetchTextbookCategories()
      fetchMockExamGrades()
      fetchSupplementaryBooks()
    }
  }, [activeTab, isVerified, isNewExamMode])

  // 문제은행 화면이 열리면 교과서, 모의고사, 부교재 목록을 불러온다
  useEffect(() => {
    if (activeTab === 'admin' && isAdmin && adminSubTab === 'questionBank') {
      fetchTextbookCategories()
      fetchMockExamGrades()
      fetchSupplementaryBooks()
    }
  }, [activeTab, isAdmin, adminSubTab])

  const fetchExamSchools = async () => {
    try {
      const response = await fetch(`${API_BASE}/exam-papers/schools`)
      const data = await response.json()
      setExamSchools(data.schools || [])
    } catch (error) {
      console.error('Error fetching exam schools:', error)
    }
  }

  const fetchSchoolSido = async () => {
    try {
      const response = await fetch(`${API_BASE}/schools/sido`)
      const data = await response.json()
      setSchoolSidoList(data.sido || [])
    } catch (error) {
      console.error('Error fetching sido:', error)
    }
  }

  const selectedNewExamPeriod = buildExamSheetKey({
    year: newExamSheetYear,
    grade: newExamSheetGrade,
    semester: newExamSheetSemester,
    examType: newExamSheetExamType,
  })

  const newExamPeriodMenuOpen =
    showNewExamYearDropdown
    || showNewExamGradeDropdown
    || showNewExamSemesterDropdown
    || showNewExamExamTypeDropdown

  const closeNewExamPeriodMenus = () => {
    setShowNewExamYearDropdown(false)
    setShowNewExamGradeDropdown(false)
    setShowNewExamSemesterDropdown(false)
    setShowNewExamExamTypeDropdown(false)
  }

  const selectedTargetExamPeriod = buildExamSheetKey({
    year: targetExamSheetYear,
    grade: targetExamSheetGrade,
    semester: targetExamSheetSemester,
    examType: targetExamSheetExamType,
  })

  const targetExamPeriodMenuOpen =
    showTargetExamYearDropdown
    || showTargetExamGradeDropdown
    || showTargetExamSemesterDropdown
    || showTargetExamExamTypeDropdown

  const closeTargetExamPeriodMenus = () => {
    setShowTargetExamYearDropdown(false)
    setShowTargetExamGradeDropdown(false)
    setShowTargetExamSemesterDropdown(false)
    setShowTargetExamExamTypeDropdown(false)
  }

  const closeTargetScopeMenus = () => {
    closeTargetExamPeriodMenus()
    setShowTargetTextbookCategoryDropdown(false)
    setShowTargetTextbookDropdown(false)
    setShowTargetMockGradeDropdown(false)
    setShowTargetMockExamDropdown(false)
    setShowTargetSupplementaryDropdown(false)
  }

  const openTargetExamPeriodMenu = (field) => {
    setShowTargetExamYearDropdown(field === 'year')
    setShowTargetExamGradeDropdown(field === 'grade')
    setShowTargetExamSemesterDropdown(field === 'semester')
    setShowTargetExamExamTypeDropdown(field === 'examType')
    setShowSchoolSidoDropdown(false)
    setShowSchoolSigunguDropdown(false)
    setShowSchoolNameDropdown(false)
    closeNewExamPeriodMenus()
    setShowTextbookDropdown(false)
    setShowTextbookCategoryDropdown(false)
    setShowMockGradeDropdown(false)
    setShowMockExamDropdown(false)
    setShowSupplementaryDropdown(false)
    setShowTargetTextbookCategoryDropdown(false)
    setShowTargetTextbookDropdown(false)
    setShowTargetMockGradeDropdown(false)
    setShowTargetMockExamDropdown(false)
    setShowTargetSupplementaryDropdown(false)
  }

  const openNewExamPeriodMenu = (field) => {
    setShowNewExamYearDropdown(field === 'year')
    setShowNewExamGradeDropdown(field === 'grade')
    setShowNewExamSemesterDropdown(field === 'semester')
    setShowNewExamExamTypeDropdown(field === 'examType')
    setShowSchoolSidoDropdown(false)
    setShowSchoolSigunguDropdown(false)
    setShowSchoolNameDropdown(false)
    setShowTextbookDropdown(false)
    setShowTextbookCategoryDropdown(false)
    setShowMockGradeDropdown(false)
    setShowMockExamDropdown(false)
    setShowSupplementaryDropdown(false)
    closeTargetScopeMenus()
  }

  const fetchTextbookCategories = async () => {
    try {
      const response = await fetch(`${API_BASE}/textbooks/categories`)
      const data = await response.json()
      setTextbookCategoryList(data.categories || [])
    } catch (error) {
      console.error('Error fetching textbook categories:', error)
    }
  }

  const handleTextbookCategorySelect = async (category) => {
    setSelectedTextbookCategory(category)
    setShowTextbookCategoryDropdown(false)
                          setShowMockGradeDropdown(false)
                          setShowMockExamDropdown(false)
    setSelectedTextbookTitle('')
    setShowTextbookDropdown(false)
    setSelectedTextbookUnits([])
    setTextbookUnitList([])
    setTextbookTitleList([])
    setIsTextbookTitlesLoading(true)

    try {
      const response = await fetch(`${API_BASE}/textbooks/titles?category=${encodeURIComponent(category)}`)
      const data = await response.json()
      setTextbookTitleList(data.titles || [])
    } catch (error) {
      console.error('Error fetching textbook titles:', error)
    } finally {
      setIsTextbookTitlesLoading(false)
    }
  }

  const handleTextbookTitleSelect = async (title) => {
    setSelectedTextbookTitle(title)
    setShowTextbookDropdown(false)
    setShowTextbookCategoryDropdown(false)
                          setShowMockGradeDropdown(false)
                          setShowMockExamDropdown(false)
    setShowSupplementaryDropdown(false)
    closeTargetScopeMenus()
    setSelectedTextbookUnits([])
    setTextbookUnitList([])
    setIsTextbookUnitsLoading(true)

    try {
      const response = await fetch(`${API_BASE}/textbooks/units?title=${encodeURIComponent(title)}`)
      const data = await response.json()
      setTextbookUnitList(data.units || [])
    } catch (error) {
      console.error('Error fetching textbook units:', error)
    } finally {
      setIsTextbookUnitsLoading(false)
    }
  }

  const handleTextbookUnitToggle = (unit) => {
    setSelectedTextbookUnits((prev) => (
      prev.includes(unit) ? prev.filter((item) => item !== unit) : [...prev, unit]
    ))
  }

  const fetchMockExamGrades = async () => {
    try {
      const response = await fetch(`${API_BASE}/mock-exams/grades`)
      const data = await response.json()
      setMockExamGradeList(data.grades || [])
    } catch (error) {
      console.error('Error fetching mock exam grades:', error)
    }
  }

  const handleMockExamGradeSelect = async (grade) => {
    setSelectedMockExamGrade(grade)
    setShowMockGradeDropdown(false)
    setShowMockExamDropdown(false)
    setSelectedMockExams([])
    setMockExamList([])
    setIsMockExamNamesLoading(true)

    try {
      const response = await fetch(`${API_BASE}/mock-exams?grade=${encodeURIComponent(grade)}`)
      const data = await response.json()
      setMockExamList(data.mockExams || [])
    } catch (error) {
      console.error('Error fetching mock exams:', error)
    } finally {
      setIsMockExamNamesLoading(false)
    }
  }

  const handleMockExamToggle = (name) => {
    setSelectedMockExams((prev) => (
      prev.includes(name) ? prev.filter((item) => item !== name) : [...prev, name]
    ))
  }

  const fetchSupplementaryBooks = async () => {
    try {
      const response = await fetch(`${API_BASE}/supplementary-books/names`)
      const data = await response.json()
      setSupplementaryBookList(data.bookNames || [])
    } catch (error) {
      console.error('Error fetching supplementary books:', error)
    }
  }

  const handleSupplementaryBookSelect = async (bookName) => {
    setSelectedSupplementaryBook(bookName)
    setShowSupplementaryDropdown(false)
    closeTargetScopeMenus()
    setSelectedSupplementaryScopes([])
    setSupplementaryScopeList([])
    setIsSupplementaryScopesLoading(true)

    try {
      const response = await fetch(
        `${API_BASE}/supplementary-books/scopes?bookName=${encodeURIComponent(bookName)}`
      )
      const data = await response.json()
      setSupplementaryScopeList(data.scopes || [])
    } catch (error) {
      console.error('Error fetching supplementary scopes:', error)
    } finally {
      setIsSupplementaryScopesLoading(false)
    }
  }

  const handleSupplementaryScopeToggle = (scope) => {
    setSelectedSupplementaryScopes((prev) => (
      prev.includes(scope) ? prev.filter((item) => item !== scope) : [...prev, scope]
    ))
  }

  const closeBankScopeMenus = () => {
    setShowBankTextbookCategoryDropdown(false)
    setShowBankTextbookDropdown(false)
    setShowBankMockGradeDropdown(false)
    setShowBankSupplementaryDropdown(false)
  }

  const handleBankTextbookCategorySelect = async (category) => {
    setSelectedBankTextbookCategory(category)
    closeBankScopeMenus()
    setSelectedBankTextbookTitle('')
    setSelectedBankTextbookUnits([])
    setBankTextbookUnitList([])
    setBankTextbookTitleList([])
    setIsBankTextbookTitlesLoading(true)

    try {
      const response = await fetch(`${API_BASE}/textbooks/titles?category=${encodeURIComponent(category)}`)
      const data = await response.json()
      setBankTextbookTitleList(data.titles || [])
    } catch (error) {
      console.error('Error fetching textbook titles:', error)
    } finally {
      setIsBankTextbookTitlesLoading(false)
    }
  }

  const handleBankTextbookTitleSelect = async (title) => {
    setSelectedBankTextbookTitle(title)
    closeBankScopeMenus()
    setSelectedBankTextbookUnits([])
    setBankTextbookUnitList([])
    setIsBankTextbookUnitsLoading(true)

    try {
      const response = await fetch(`${API_BASE}/textbooks/units?title=${encodeURIComponent(title)}`)
      const data = await response.json()
      setBankTextbookUnitList(data.units || [])
    } catch (error) {
      console.error('Error fetching textbook units:', error)
    } finally {
      setIsBankTextbookUnitsLoading(false)
    }
  }

  const handleBankTextbookUnitToggle = (unit) => {
    setSelectedBankTextbookUnits((prev) => (
      prev.includes(unit) ? prev.filter((item) => item !== unit) : [...prev, unit]
    ))
  }

  const handleBankMockExamGradeSelect = async (grade) => {
    setSelectedBankMockExamGrade(grade)
    closeBankScopeMenus()
    setSelectedBankMockExams([])
    setBankMockExamList([])
    setIsBankMockExamNamesLoading(true)

    try {
      const response = await fetch(`${API_BASE}/mock-exams?grade=${encodeURIComponent(grade)}`)
      const data = await response.json()
      setBankMockExamList(data.mockExams || [])
    } catch (error) {
      console.error('Error fetching mock exams:', error)
    } finally {
      setIsBankMockExamNamesLoading(false)
    }
  }

  const handleBankMockExamToggle = (name) => {
    setSelectedBankMockExams((prev) => (
      prev.includes(name) ? prev.filter((item) => item !== name) : [...prev, name]
    ))
  }

  const handleBankSupplementaryBookSelect = async (bookName) => {
    setSelectedBankSupplementaryBook(bookName)
    closeBankScopeMenus()
    setSelectedBankSupplementaryScopes([])
    setBankSupplementaryScopeList([])
    setIsBankSupplementaryScopesLoading(true)

    try {
      const response = await fetch(
        `${API_BASE}/supplementary-books/scopes?bookName=${encodeURIComponent(bookName)}`
      )
      const data = await response.json()
      setBankSupplementaryScopeList(data.scopes || [])
    } catch (error) {
      console.error('Error fetching supplementary scopes:', error)
    } finally {
      setIsBankSupplementaryScopesLoading(false)
    }
  }

  const handleBankSupplementaryScopeToggle = (scope) => {
    setSelectedBankSupplementaryScopes((prev) => (
      prev.includes(scope) ? prev.filter((item) => item !== scope) : [...prev, scope]
    ))
  }

  const handleMakeBankQuestions = async () => {
    if (bankMakeLockRef.current || isMakingBankQuestions) return
    setBankQuestionMessage('')
    setBankQuestionError('')

    if (!bankUploadFile) {
      setBankQuestionError('파일을 올려주세요')
      return
    }

    const hasTextbook = selectedBankTextbookTitle && selectedBankTextbookUnits.length > 0
    const hasMock = selectedBankMockExams.length > 0
    const hasSupplementary = selectedBankSupplementaryBook && selectedBankSupplementaryScopes.length > 0
    if (!hasTextbook && !hasMock && !hasSupplementary) {
      setBankQuestionError('교과서 단원, 모의고사, 부교재 범위 중 하나를 선택해주세요')
      return
    }

    const formData = new FormData()
    formData.append('file', bankUploadFile)
    formData.append('scope', JSON.stringify({
      textbook: {
        title: selectedBankTextbookTitle,
        units: selectedBankTextbookUnits,
      },
      mockExams: selectedBankMockExams,
      supplementary: {
        bookName: selectedBankSupplementaryBook,
        scopes: selectedBankSupplementaryScopes,
      },
    }))

    bankMakeLockRef.current = true
    setIsMakingBankQuestions(true)
    try {
      const response = await fetch(`${API_BASE}/question-bank/generate`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${localStorage.getItem('accessToken') || ''}`,
        },
        body: formData,
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        setBankQuestionError(data.error || '문제를 만들지 못했습니다')
        return
      }
      setBankQuestionMessage(data.message || '문제를 만들었습니다')
    } catch (error) {
      console.error('Make bank questions error:', error)
      setBankQuestionError('서버 연결에 실패했습니다')
    } finally {
      bankMakeLockRef.current = false
      setIsMakingBankQuestions(false)
    }
  }

  const closeBaseScopeMenus = () => {
    setShowTextbookCategoryDropdown(false)
    setShowTextbookDropdown(false)
    setShowMockGradeDropdown(false)
    setShowMockExamDropdown(false)
    setShowSupplementaryDropdown(false)
    closeNewExamPeriodMenus()
    closeTargetExamPeriodMenus()
  }

  const handleTargetTextbookCategorySelect = async (category) => {
    setSelectedTargetTextbookCategory(category)
    setShowTargetTextbookCategoryDropdown(false)
    setShowTargetMockGradeDropdown(false)
    setShowTargetMockExamDropdown(false)
    setShowTargetSupplementaryDropdown(false)
    closeBaseScopeMenus()
    setSelectedTargetTextbookTitle('')
    setShowTargetTextbookDropdown(false)
    setSelectedTargetTextbookUnits([])
    setTargetTextbookUnitList([])
    setTargetTextbookTitleList([])
    setIsTargetTextbookTitlesLoading(true)

    try {
      const response = await fetch(`${API_BASE}/textbooks/titles?category=${encodeURIComponent(category)}`)
      const data = await response.json()
      setTargetTextbookTitleList(data.titles || [])
    } catch (error) {
      console.error('Error fetching textbook titles:', error)
    } finally {
      setIsTargetTextbookTitlesLoading(false)
    }
  }

  const handleTargetTextbookTitleSelect = async (title) => {
    setSelectedTargetTextbookTitle(title)
    setShowTargetTextbookDropdown(false)
    setShowTargetTextbookCategoryDropdown(false)
    setShowTargetMockGradeDropdown(false)
    setShowTargetMockExamDropdown(false)
    setShowTargetSupplementaryDropdown(false)
    closeBaseScopeMenus()
    setSelectedTargetTextbookUnits([])
    setTargetTextbookUnitList([])
    setIsTargetTextbookUnitsLoading(true)

    try {
      const response = await fetch(`${API_BASE}/textbooks/units?title=${encodeURIComponent(title)}`)
      const data = await response.json()
      setTargetTextbookUnitList(data.units || [])
    } catch (error) {
      console.error('Error fetching textbook units:', error)
    } finally {
      setIsTargetTextbookUnitsLoading(false)
    }
  }

  const handleTargetTextbookUnitToggle = (unit) => {
    setSelectedTargetTextbookUnits((prev) => (
      prev.includes(unit) ? prev.filter((item) => item !== unit) : [...prev, unit]
    ))
  }

  const handleTargetMockExamGradeSelect = async (grade) => {
    setSelectedTargetMockExamGrade(grade)
    setShowTargetMockGradeDropdown(false)
    setShowTargetMockExamDropdown(false)
    setShowTargetTextbookCategoryDropdown(false)
    setShowTargetTextbookDropdown(false)
    setShowTargetSupplementaryDropdown(false)
    closeBaseScopeMenus()
    setSelectedTargetMockExams([])
    setTargetMockExamList([])
    setIsTargetMockExamNamesLoading(true)

    try {
      const response = await fetch(`${API_BASE}/mock-exams?grade=${encodeURIComponent(grade)}`)
      const data = await response.json()
      setTargetMockExamList(data.mockExams || [])
    } catch (error) {
      console.error('Error fetching mock exams:', error)
    } finally {
      setIsTargetMockExamNamesLoading(false)
    }
  }

  const handleTargetMockExamToggle = (name) => {
    setSelectedTargetMockExams((prev) => (
      prev.includes(name) ? prev.filter((item) => item !== name) : [...prev, name]
    ))
  }

  const handleTargetSupplementaryBookSelect = async (bookName) => {
    setSelectedTargetSupplementaryBook(bookName)
    setShowTargetSupplementaryDropdown(false)
    setShowTargetTextbookCategoryDropdown(false)
    setShowTargetTextbookDropdown(false)
    setShowTargetMockGradeDropdown(false)
    setShowTargetMockExamDropdown(false)
    closeBaseScopeMenus()
    setSelectedTargetSupplementaryScopes([])
    setTargetSupplementaryScopeList([])
    setIsTargetSupplementaryScopesLoading(true)

    try {
      const response = await fetch(
        `${API_BASE}/supplementary-books/scopes?bookName=${encodeURIComponent(bookName)}`
      )
      const data = await response.json()
      setTargetSupplementaryScopeList(data.scopes || [])
    } catch (error) {
      console.error('Error fetching supplementary scopes:', error)
    } finally {
      setIsTargetSupplementaryScopesLoading(false)
    }
  }

  const handleTargetSupplementaryScopeToggle = (scope) => {
    setSelectedTargetSupplementaryScopes((prev) => (
      prev.includes(scope) ? prev.filter((item) => item !== scope) : [...prev, scope]
    ))
  }

  const handleSchoolSidoSelect = async (sido) => {
    setSelectedSchoolSido(sido)
    setShowSchoolSidoDropdown(false)
    setSelectedSchoolSigungu('')
    setSchoolSigunguList([])
    setSelectedSchoolName('')
    setSchoolNameList([])
    setShowSchoolSigunguDropdown(false)
    setShowSchoolNameDropdown(false)
    setIsSchoolSigunguLoading(true)
    setIsSchoolNameLoading(false)

    try {
      const response = await fetch(`${API_BASE}/schools/sigungu?sido=${encodeURIComponent(sido)}`)
      const data = await response.json()
      setSchoolSigunguList(data.sigungu || [])
    } catch (error) {
      console.error('Error fetching sigungu:', error)
    } finally {
      setIsSchoolSigunguLoading(false)
    }
  }

  const handleSchoolSigunguSelect = async (sigungu) => {
    setSelectedSchoolSigungu(sigungu)
    setShowSchoolSigunguDropdown(false)
    setSelectedSchoolName('')
    setSchoolNameList([])
    setShowSchoolNameDropdown(false)
    setIsSchoolNameLoading(true)

    try {
      const response = await fetch(
        `${API_BASE}/schools/names?sido=${encodeURIComponent(selectedSchoolSido)}&sigungu=${encodeURIComponent(sigungu)}`
      )
      const data = await response.json()
      setSchoolNameList(data.schools || [])
    } catch (error) {
      console.error('Error fetching school names:', error)
    } finally {
      setIsSchoolNameLoading(false)
    }
  }

  const handleSchoolNameSelect = (schoolName) => {
    setSelectedSchoolName(schoolName)
    setShowSchoolNameDropdown(false)
  }

  const buildExamModelItemsFromAnalysis = (questions) => {
    const toSourceList = (values) => values
      .map((source) => String(source).trim())
      .filter(Boolean)
    const sourcesByType = {
      교과서: toSourceList(selectedTargetTextbookUnits),
      모의고사: toSourceList(selectedTargetMockExams),
      부교재: toSourceList(selectedTargetSupplementaryScopes),
      기타: [],
    }

    const items = []
    for (let index = 0; index < questions.length; index++) {
      const item = questions[index]
      const sourceType = String(item.source_kind || '').trim()
      if (!['교과서', '모의고사', '부교재', '기타'].includes(sourceType)) {
        return { error: `${index + 1}번 문항의 출처를 알 수 없습니다` }
      }
      items.push({
        compositionNo: String(item.number ?? index + 1).trim(),
        sourceType,
        sources: sourcesByType[sourceType],
        question: item.question ?? '',
        answerFormat: item.answer_format ?? '',
        questionType: item.question_type ?? '',
      })
    }
    return { items }
  }

  const persistExamModel = async (questions) => {
    const built = buildExamModelItemsFromAnalysis(questions)
    if (built.error) {
      setExamModelError(built.error)
      return false
    }

    setIsSavingExamModel(true)
    try {
      const response = await fetch(`${API_BASE}/exam-papers/model`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${localStorage.getItem('accessToken') || ''}`,
        },
        body: JSON.stringify({
          school: selectedSchoolName,
          examSheet: selectedTargetExamPeriod,
          referenceExamSheet: selectedNewExamPeriod,
          items: built.items,
        }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        setExamModelError(data.error || '시험지모델을 저장하지 못했습니다')
        return false
      }
      setExamModelMessage(
        data.updated
          ? `시험지모델을 수정했습니다. 시험지id ${data.paperId}, 유형 ${data.typeUpdated ?? 0}개, 출처 ${data.sourceUpdated ?? 0}개 반영`
          : `시험지모델을 저장했습니다. 시험지id ${data.paperId}`
      )
      return true
    } catch (error) {
      console.error('Create exam model error:', error)
      setExamModelError('시험지모델 저장 중 서버 연결에 실패했습니다')
      return false
    } finally {
      setIsSavingExamModel(false)
    }
  }

  // 새로 만들기: 분석 후 같은 흐름에서 시험지모델을 저장한다
  const handleAnalyzeNewExam = async () => {
    if (isAnalyzingNewExam || isSavingExamModel) return

    if (!selectedSchoolName) {
      setNewExamAnalysisError('학교를 선택해주세요')
      return
    }
    if (!selectedNewExamPeriod) {
      setNewExamAnalysisError('기출 시험지의 연도, 학년, 학기, 중간·기말을 모두 선택해주세요')
      return
    }
    if (!selectedTargetExamPeriod) {
      setNewExamAnalysisError('예상적중시험지의 연도, 학년, 학기, 중간·기말을 모두 선택해주세요')
      return
    }
    if (newExamImageFiles.length === 0 && !newExamPdfFile) {
      setNewExamAnalysisError('시험지 사진 또는 PDF를 올려주세요')
      return
    }

    setIsAnalyzingNewExam(true)
    setNewExamAnalysis([])
    setNewExamAnalysisError('')
    setNewExamTypeMessage('')
    setExamModelMessage('')
    setExamModelError('')

    try {
      const formData = new FormData()
      for (const file of newExamImageFiles) {
        const resized = await shrinkImageForUpload(file)
        formData.append('images', resized, resized.name)
      }
      if (newExamPdfFile) formData.append('pdf', newExamPdfFile)
      if (selectedSchoolName) formData.append('school', selectedSchoolName)
      if (selectedNewExamPeriod) formData.append('examSheet', selectedNewExamPeriod)
      formData.append('scope', JSON.stringify({
        textbook: {
          title: selectedTextbookTitle,
          units: selectedTextbookUnits,
        },
        mockExams: selectedMockExams,
        supplementary: {
          bookName: selectedSupplementaryBook,
          scopes: selectedSupplementaryScopes,
        },
      }))

      const response = await fetch(`${API_BASE}/exam-analysis/analyze`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${localStorage.getItem('accessToken') || ''}` },
        body: formData
      })
      const data = await response.json()

      if (response.ok) {
        const questions = (data.questions || []).map((item) => ({
          ...item,
          question: item.question ?? item.instruction ?? '',
        }))
        if (questions.length === 0) {
          setNewExamAnalysisError('시험지에서 문항을 찾지 못했습니다')
          return
        }
        setNewExamAnalysis(questions)
        if (data.typeUpdated > 0) {
          setNewExamTypeMessage(`유형 ${data.typeUpdated}개를 분석한 유형으로 바꿨습니다.`)
        }
        setIsAnalyzingNewExam(false)
        await persistExamModel(questions)
      } else if (response.status === 401 || response.status === 403) {
        setNewExamAnalysisError(data.error || '로그인이 만료되었습니다. 다시 로그인해주세요')
      } else {
        setNewExamAnalysisError(data.error || '분석에 실패했습니다')
      }
    } catch (error) {
      console.error('Analyze new exam error:', error)
      setNewExamAnalysisError('서버 연결에 실패했습니다')
    } finally {
      setIsAnalyzingNewExam(false)
    }
  }

  const handleDownloadAnalysisPdf = async () => {
    if (isDownloadingAnalysis || newExamAnalysis.length === 0) return
    setAnalysisPdfError('')
    setIsDownloadingAnalysis(true)

    try {
      const response = await fetch(`${API_BASE}/exam-analysis/pdf`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          school: selectedSchoolName,
          examSheet: selectedNewExamPeriod,
          items: newExamAnalysis.map((item) => ({
            number: item.number ?? '',
            questionType: item.question_type ?? '',
            question: item.question ?? '',
            sourceLabel: item.source_label ?? ''
          }))
        })
      })

      if (!response.ok) {
        const data = await response.json().catch(() => ({}))
        setAnalysisPdfError(data.error || 'PDF를 만들지 못했습니다')
        return
      }

      const blob = await response.blob()
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      const safeName = `문항분석_${selectedSchoolName || '학교'}_${selectedNewExamPeriod || '시험지'}`
        .replace(/[\\/:*?"<>|]/g, '_')
      link.href = url
      link.download = `${safeName}.pdf`
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
    } catch (error) {
      console.error('Error downloading analysis PDF:', error)
      setAnalysisPdfError('PDF를 만들지 못했습니다')
    } finally {
      setIsDownloadingAnalysis(false)
    }
  }

  const handleExamSchoolSelect = async (school) => {
    setIsNewExamMode(false)
    setSelectedExamSchool(school)
    setShowExamSchoolDropdown(false)
    setSelectedExamSheet('')
    setExamSheets([])
    setShowExamSheetDropdown(false)
    setGeneratedExamItems([])
    setGeneratedExamReferenceSheet('')
    setGeneratedExamTargetScopes({ textbook: [], mockExams: [], supplementary: [] })
    setExamGenerateError('')
    setExamPdfError('')
    setIsGeneratingExam(false)
    examBuildRequestRef.current += 1

    try {
      const response = await fetch(`${API_BASE}/exam-papers/sheets?school=${encodeURIComponent(school)}`)
      const data = await response.json()
      setExamSheets(data.examSheets || [])
    } catch (error) {
      console.error('Error fetching exam sheets:', error)
    }
  }

  const handleExamSheetSelect = async (examSheet) => {
    setSelectedExamSheet(examSheet)
    setShowExamSheetDropdown(false)
    setGeneratedExamItems([])
    setGeneratedExamReferenceSheet('')
    setGeneratedExamTargetScopes({ textbook: [], mockExams: [], supplementary: [] })
    setExamGenerateError('')
    setExamPdfError('')

    const requestId = ++examBuildRequestRef.current
    setIsGeneratingExam(true)

    try {
      const params = new URLSearchParams({
        school: selectedExamSchool,
        examSheet
      })
      const response = await fetch(`${API_BASE}/exam-papers/build?${params}`)
      const data = await response.json()
      if (requestId !== examBuildRequestRef.current) return

      if (!response.ok) {
        setExamGenerateError(data.error || '시험 문제를 만들지 못했습니다')
        return
      }

      setGeneratedExamReferenceSheet(data.referenceExamSheet || '')
      setGeneratedExamTargetScopes({
        textbook: data.targetScopes?.textbook || [],
        mockExams: data.targetScopes?.mockExams || [],
        supplementary: data.targetScopes?.supplementary || [],
      })
      setGeneratedExamItems((data.items || []).map((item) => {
        const screenItem = { ...item }
        delete screenItem.answer
        return screenItem
      }))
    } catch (error) {
      console.error('Error building exam paper:', error)
      if (requestId !== examBuildRequestRef.current) return
      setExamGenerateError('시험 문제를 만들지 못했습니다')
    } finally {
      if (requestId === examBuildRequestRef.current) {
        setIsGeneratingExam(false)
      }
    }
  }

  const handleReceiveExam = async () => {
    if (isDownloadingExam || generatedExamItems.length === 0) return
    setExamPdfError('')
    setIsDownloadingExam(true)

    try {
      const response = await fetch(`${API_BASE}/exam-papers/pdf`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          school: selectedExamSchool,
          examSheet: selectedExamSheet,
          referenceExamSheet: generatedExamReferenceSheet || null,
          targetScopes: generatedExamTargetScopes,
          items: generatedExamItems
        })
      })

      if (!response.ok) {
        const data = await response.json().catch(() => ({}))
        setExamPdfError(data.error || 'PDF를 만들지 못했습니다')
        return
      }

      const blob = await response.blob()
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      const safeName = `${selectedExamSchool}_${selectedExamSheet}`.replace(/[\\/:*?"<>|]/g, '_')
      link.href = url
      link.download = `${safeName}.pdf`
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
    } catch (error) {
      console.error('Error downloading exam PDF:', error)
      setExamPdfError('PDF를 만들지 못했습니다')
    } finally {
      setIsDownloadingExam(false)
    }
  }

  // 블럭영작 책 목록 조회
  const fetchBlockwritingBooks = async () => {
    try {
      const response = await fetch(`${API_BASE}/blocks/books`)
      const data = await response.json()
      setBlockwritingBooks(data.books || [])
    } catch (error) {
      console.error('Error fetching blockwriting books:', error)
    }
  }

  // 블럭영작 책 선택 시 레슨 목록 조회
  const handleBlockwritingBookSelect = async (book) => {
    setSelectedBlockwritingBook(book)
    setShowBlockwritingBookDropdown(false)
    // 하위 선택 초기화
    setSelectedBlockwritingLesson('')
    setBlockwritingLessons([])
    setSelectedBlockwritingSentenceNumber('')
    setBlockwritingSentenceNumbers([])
    setBlockwritingQuestions([])
    setIsBlockwritingStarted(false)
    resetBlockwritingState()

    try {
      const response = await fetch(`${API_BASE}/blocks/lessons?book=${encodeURIComponent(book)}`)
      const data = await response.json()
      setBlockwritingLessons(data.lessons || [])
    } catch (error) {
      console.error('Error fetching blockwriting lessons:', error)
    }
  }

  // 블럭영작 레슨 선택 시 문장번호 목록 조회
  const handleBlockwritingLessonSelect = async (lesson) => {
    setSelectedBlockwritingLesson(lesson)
    setShowBlockwritingLessonDropdown(false)
    // 하위 선택 초기화
    setSelectedBlockwritingSentenceNumber('')
    setBlockwritingSentenceNumbers([])
    setBlockwritingQuestions([])
    setIsBlockwritingStarted(false)
    resetBlockwritingState()

    try {
      const response = await fetch(
        `${API_BASE}/blocks/sentence-numbers?book=${encodeURIComponent(selectedBlockwritingBook)}&lesson=${encodeURIComponent(lesson)}`
      )
      const data = await response.json()
      setBlockwritingSentenceNumbers(data.sentenceNumbers || [])
    } catch (error) {
      console.error('Error fetching sentence numbers:', error)
    }
  }

  // 블럭영작 문장번호 선택 시 문제 목록 조회 및 학습 시작
  const handleBlockwritingSentenceNumberSelect = async (sentenceNumber) => {
    setSelectedBlockwritingSentenceNumber(sentenceNumber)
    setShowBlockwritingSentenceNumberDropdown(false)

    try {
      const response = await fetch(
        `${API_BASE}/blocks/questions?book=${encodeURIComponent(selectedBlockwritingBook)}&lesson=${encodeURIComponent(selectedBlockwritingLesson)}&sentenceNumber=${encodeURIComponent(sentenceNumber)}`
      )
      const data = await response.json()
      const questions = data.questions || []
      initializeBlockwritingQuestion(questions, 0)
    } catch (error) {
      console.error('Error fetching blockwriting questions:', error)
    }
  }

  // 전체 레슨 문제 불러오기 (문장번호 선택 없이)
  const handleBlockwritingStartAll = async () => {
    if (!selectedBlockwritingBook || !selectedBlockwritingLesson) return

    setShowBlockwritingSentenceNumberDropdown(false)

    try {
      const response = await fetch(
        `${API_BASE}/blocks/questions?book=${encodeURIComponent(selectedBlockwritingBook)}&lesson=${encodeURIComponent(selectedBlockwritingLesson)}`
      )
      const data = await response.json()
      const questions = data.questions || []
      setSelectedBlockwritingSentenceNumber('')
      initializeBlockwritingQuestion(questions, 0)
    } catch (error) {
      console.error('Error fetching all blockwriting questions:', error)
    }
  }

  // 블럭영작 상태 초기화
  const resetBlockwritingState = () => {
    setKoreanBlocks([])
    setEnglishBlocks([])
    setCurrentUnitBlockIndex(0)
    setCompletedBlocks([])
    setBlockwritingPhase('block')
    setShowKoreanBlocks(true)
    setBlockwritingAnswer('')
    setShowBlockwritingModal(false)
    setBlockwritingModalType('')
    setBlockwritingModalContent({ correctAnswer: '' })
  }

  // 블럭영작 문제 초기화 (⑨ 과정)
  const initializeBlockwritingQuestion = (questions, index) => {
    setBlockwritingQuestions(questions)
    setCurrentBlockwritingIndex(index)
    
    if (questions.length > 0 && questions[index]) {
      const question = questions[index]
      // ⑨-3: korean_blocks를 "/" 기준으로 분리하여 배열로 저장
      const kBlocks = question.korean_blocks ? question.korean_blocks.split('/').map(b => b.trim()) : []
      // ⑨-4: english를 "/" 기준으로 분리하여 배열로 저장
      const eBlocks = question.english ? question.english.split('/').map(b => b.trim()) : []
      
      setKoreanBlocks(kBlocks)
      setEnglishBlocks(eBlocks)
      setCurrentUnitBlockIndex(0)
      setCompletedBlocks([])
      setBlockwritingPhase('block')
      setShowKoreanBlocks(true)
      setBlockwritingAnswer('')
      setIsBlockwritingStarted(true)
      setShowBlockwritingModal(false)
      
      // 입력창에 포커스
      setTimeout(() => {
        blockwritingAnswerInputRef.current?.focus()
      }, 100)
    }
  }

  // 현재 블럭영작 문제
  const currentBlockwritingQuestion = blockwritingQuestions[currentBlockwritingIndex]

  // 정답 비교용 정규화: 앞뒤 공백 제거 + 연속 공백을 하나로
  const normalizeBlockwritingAnswer = (str) => (str || '').trim().replace(/\s+/g, ' ')

  // 블럭영작 정답 확인 (⑩, ⑪ 과정)
  const checkBlockwritingAnswer = () => {
    if (!blockwritingAnswer.trim()) return

    const userAnswer = normalizeBlockwritingAnswer(blockwritingAnswer)
    
    if (blockwritingPhase === 'block') {
      // 단위 블럭 모드 (⑪ 과정)
      const correctAnswer = normalizeBlockwritingAnswer(englishBlocks[currentUnitBlockIndex] || '')
      
      // 정답 비교 (대소문자 무시, 공백 정규화)
      const normalizedUserAnswer = userAnswer.toLowerCase()
      const normalizedCorrectAnswer = correctAnswer.toLowerCase()
      
      if (normalizedUserAnswer === normalizedCorrectAnswer) {
        // ⑪-1: 정답인 경우
        speakEnglish(correctAnswer)
        
        // 현재 블럭을 완료 처리
        const newCompletedBlocks = [...completedBlocks, currentUnitBlockIndex]
        setCompletedBlocks(newCompletedBlocks)
        setBlockwritingAnswer('')
        
        // 마지막 단위 블럭인지 확인
        if (currentUnitBlockIndex >= koreanBlocks.length - 1) {
          // ⑫: 모든 단위 블럭 완료 - 한글 블럭 숨기고 전체 문장 모드로 전환
          setShowKoreanBlocks(false)
          setBlockwritingPhase('full')
        } else {
          // 다음 단위 블럭으로 이동
          setCurrentUnitBlockIndex(prev => prev + 1)
        }
        
        // 입력창에 포커스
        setTimeout(() => {
          blockwritingAnswerInputRef.current?.focus()
        }, 100)
      } else {
        // ⑪-2: 오답인 경우 - 모달로 정답 표시
        speakEnglish(correctAnswer)
        setBlockwritingModalType('incorrect')
        setBlockwritingModalContent({ correctAnswer })
        setShowBlockwritingModal(true)
        // 다음 블럭으로 넘어가지 않음 - 사용자가 수정 후 다시 시도
      }
    } else {
      // 전체 문장 모드 (⑬, ⑭ 과정)
      const fullEnglish = normalizeBlockwritingAnswer((currentBlockwritingQuestion?.english || '').replace(/\//g, ''))
      
      // 정답 비교 (대소문자 무시, 공백 정규화)
      const normalizedUserAnswer = userAnswer.toLowerCase()
      const normalizedCorrectAnswer = fullEnglish.toLowerCase()
      const isCorrect = normalizedUserAnswer === normalizedCorrectAnswer

      // blocks_progress에 수행 기록 저장 (로그인 사용자만)
      if (userId) {
        fetch(`${API_BASE}/blocks/progress`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userId,
            blocksId: currentBlockwritingQuestion?.id,
            book: currentBlockwritingQuestion?.book,
            lesson: currentBlockwritingQuestion?.lesson,
            sentenceNumber: currentBlockwritingQuestion?.sentence_number,
            english: currentBlockwritingQuestion?.english,
            correctAnswer: fullEnglish,
            wrongAnswer: blockwritingAnswer.trim(),
            isCorrect
          })
        }).catch(err => console.error('blocks_progress save error:', err))
      }
      
      if (isCorrect) {
        // ⑭-1: 정답인 경우
        speakEnglish(fullEnglish)
        setBlockwritingModalType('success')
        setBlockwritingModalContent({ correctAnswer: fullEnglish })
        setShowBlockwritingModal(true)
      } else {
        // ⑭-2: 오답인 경우
        speakEnglish(fullEnglish)
        setBlockwritingModalType('incorrect')
        setBlockwritingModalContent({ correctAnswer: fullEnglish })
        setShowBlockwritingModal(true)
      }
    }
  }

  // 블럭영작 모달 닫기
  const closeBlockwritingModal = () => {
    setShowBlockwritingModal(false)
    
    if (blockwritingModalType === 'incorrect') {
      // 오답 모달 닫은 후 입력창에 포커스
      setTimeout(() => {
        blockwritingAnswerInputRef.current?.focus()
      }, 100)
    }
  }

  // 정답 모달에서 확인 클릭 시 - lesson 내 다음 sentence_number로 이동 또는 과 완료 모달 표시
  const handleBlockwritingSuccessConfirm = async () => {
    setShowBlockwritingModal(false)
    setBlockwritingModalType('')
    
    const currentSentenceNumber = currentBlockwritingQuestion?.sentence_number
    const currentIdx = blockwritingSentenceNumbers.findIndex(
      sn => String(sn) === String(currentSentenceNumber)
    )
    const nextSentenceNumber = currentIdx >= 0 && currentIdx < blockwritingSentenceNumbers.length - 1
      ? blockwritingSentenceNumbers[currentIdx + 1]
      : null

    if (nextSentenceNumber != null) {
      // 다음 sentence_number의 문제 조회 후 이동
      try {
        const response = await fetch(
          `${API_BASE}/blocks/questions?book=${encodeURIComponent(selectedBlockwritingBook)}&lesson=${encodeURIComponent(selectedBlockwritingLesson)}&sentenceNumber=${encodeURIComponent(nextSentenceNumber)}`
        )
        const data = await response.json()
        const questions = data.questions || []
        if (questions.length > 0) {
          setSelectedBlockwritingSentenceNumber(nextSentenceNumber)
          initializeBlockwritingQuestion(questions, 0)
        } else {
          // 다음 문장 데이터 없음 - 과 완료로 처리
          setBlockwritingModalType('lessonComplete')
          setShowBlockwritingModal(true)
        }
      } catch (error) {
        console.error('Error fetching next blockwriting question:', error)
        setBlockwritingModalType('lessonComplete')
        setShowBlockwritingModal(true)
      }
    } else {
      // 과의 마지막 문장 완료 - 완료 모달 표시
      setBlockwritingModalType('lessonComplete')
      setShowBlockwritingModal(true)
    }
  }

  // 과 완료 모달에서 확인 클릭 시 - 선택 화면으로 돌아가기
  const returnToBlockwritingSelection = () => {
    setShowBlockwritingModal(false)
    setBlockwritingModalType('')
    setIsBlockwritingStarted(false)
    resetBlockwritingState()
  }

  // 블럭영작 Enter 키 처리
  const handleBlockwritingAnswerKeyPress = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      if (!showBlockwritingModal) {
        checkBlockwritingAnswer()
      }
    }
  }

  // 블럭영작 학습 다시하기
  const handleBlockwritingRestart = () => {
    if (blockwritingQuestions.length > 0) {
      initializeBlockwritingQuestion(blockwritingQuestions, currentBlockwritingIndex)
    }
  }

  // ===== web book 학습 관련 =====

  useEffect(() => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition
    setWebbookSpeechSupported(!!SpeechRecognition)
  }, [])

  useEffect(() => {
    if (activeTab === 'webbook' && isVerified) {
      fetchWebbookBooks()
    }
  }, [activeTab, isVerified])

  const fetchWebbookBooks = async () => {
    try {
      const response = await fetch(`${API_BASE}/spoken/books`)
      const data = await response.json()
      setWebbookBooks(data.books || [])
    } catch (error) {
      console.error('Error fetching webbook books:', error)
    }
  }

  const resetWebbookPracticeState = () => {
    setWebbookSentences([])
    setCurrentWebbookIndex(0)
    setIsWebbookStarted(false)
    setIsWebbookListening(false)
    setShowWebbookModal(false)
    setWebbookModalType('')
    setWebbookModalContent({ correctAnswer: '', userAnswer: '', attemptNumber: 1, wordMatchRatio: 0, countsAsMicAttempt: false })
    resetWebbookWrongAttempts()
    if (webbookRecognitionRef.current) {
      try {
        webbookRecognitionRef.current.stop()
      } catch {
        // ignore
      }
    }
  }

  const handleWebbookBookSelect = async (book) => {
    setSelectedWebbookBook(book)
    setShowWebbookBookDropdown(false)
    setSelectedWebbookSection('')
    setWebbookSections([])
    setSelectedWebbookUnit('')
    setWebbookUnits([])
    resetWebbookPracticeState()

    try {
      const response = await fetch(`${API_BASE}/spoken/sections?book=${encodeURIComponent(book)}`)
      const data = await response.json()
      setWebbookSections(data.sections || [])
    } catch (error) {
      console.error('Error fetching webbook sections:', error)
    }
  }

  const handleWebbookSectionSelect = async (section) => {
    setSelectedWebbookSection(section)
    setShowWebbookSectionDropdown(false)
    setSelectedWebbookUnit('')
    setWebbookUnits([])
    resetWebbookPracticeState()

    try {
      const response = await fetch(
        `${API_BASE}/spoken/units?book=${encodeURIComponent(selectedWebbookBook)}&section=${encodeURIComponent(section)}`
      )
      const data = await response.json()
      setWebbookUnits(data.units || [])
    } catch (error) {
      console.error('Error fetching webbook units:', error)
    }
  }

  const resetWebbookWrongAttempts = () => {
    webbookWrongAttemptsRef.current = []
    webbookAttemptNumberRef.current = 1
    webbookSentenceStartedAtRef.current = Date.now()
  }

  const initializeWebbookSentences = (sentences, index = 0) => {
    setWebbookSentences(sentences)
    setCurrentWebbookIndex(index)
    setIsWebbookStarted(sentences.length > 0)
    setShowWebbookModal(false)
    setWebbookModalType('')
    setWebbookModalContent({ correctAnswer: '', userAnswer: '', attemptNumber: 1, wordMatchRatio: 0, countsAsMicAttempt: false })
    resetWebbookWrongAttempts()
  }

  const handleWebbookUnitSelect = async (unit) => {
    setSelectedWebbookUnit(unit)
    setShowWebbookUnitDropdown(false)

    try {
      const response = await fetch(
        `${API_BASE}/spoken/sentences?book=${encodeURIComponent(selectedWebbookBook)}&section=${encodeURIComponent(selectedWebbookSection)}&unit=${encodeURIComponent(unit)}`
      )
      const data = await response.json()
      initializeWebbookSentences(data.sentences || [], 0)
    } catch (error) {
      console.error('Error fetching webbook sentences:', error)
    }
  }

  const currentWebbookSentence = webbookSentences[currentWebbookIndex]

  const normalizeSpokenEnglish = (str) =>
    (str || '').trim().replace(/\s+/g, ' ').replace(/[^\w\s']/g, '').toLowerCase()

  const tokenizeSpokenEnglish = (str) => {
    const normalized = normalizeSpokenEnglish(str)
    return normalized ? normalized.split(' ').filter(Boolean) : []
  }

  // 정답 단어 중 사용자가 말한 동일 단어 비율 (0~1)
  const calcSpokenWordMatchRatio = (userText, correctText) => {
    const correctWords = tokenizeSpokenEnglish(correctText)
    if (correctWords.length === 0) return 0

    const remainingUserWords = [...tokenizeSpokenEnglish(userText)]
    let matched = 0
    for (const word of correctWords) {
      const idx = remainingUserWords.indexOf(word)
      if (idx !== -1) {
        matched += 1
        remainingUserWords.splice(idx, 1)
      }
    }
    return matched / correctWords.length
  }

  const compareSpokenAnswer = (userText, correctText) =>
    normalizeSpokenEnglish(userText) === normalizeSpokenEnglish(correctText)

  const saveWebbookProgress = async (sentence, spokenText, isCorrect, { countsAsMicAttempt = true } = {}) => {
    if (!userId) {
      console.warn('webbook progress: 로그인(userId)이 없어 저장하지 않습니다')
      return false
    }
    if (!sentence) return false

    const book = sentence.book || selectedWebbookBook
    const section = sentence.section || selectedWebbookSection
    const unit = sentence.unit || selectedWebbookUnit
    const engSen = (sentence.eng_sen || '').trim()
    const korSen = (sentence.kor_sen || '').trim()

    if (!book || !unit || !engSen || !korSen) {
      console.warn('webbook progress: 필수 필드 누락', { book, unit, engSen, korSen })
      return false
    }

    const trimmedAnswer = (spokenText || '').trim()
    if (!isCorrect && trimmedAnswer) {
      webbookWrongAttemptsRef.current.push(trimmedAnswer)
    }

    const startedAt = webbookSentenceStartedAtRef.current
    const elapsedSeconds =
      startedAt != null ? Math.max(0, Math.round((Date.now() - startedAt) / 1000)) : null
    const priorWrongAttempts = [...webbookWrongAttemptsRef.current]
    const wrongAttemptsSummary =
      isCorrect && priorWrongAttempts.length > 0 ? priorWrongAttempts.join(' | ') : null
    const attemptNumber = webbookAttemptNumberRef.current

    try {
      const response = await fetch(`${API_BASE}/spoken/progress`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId,
          spokenSentenceId: sentence.id ?? null,
          book,
          section: section || null,
          unit,
          engSen,
          korSen,
          userAnswer: trimmedAnswer || null,
          wrongAnswer: isCorrect ? null : trimmedAnswer || null,
          wrongAttempts: wrongAttemptsSummary,
          isCorrect: !!isCorrect,
          sentenceIndex: currentWebbookIndex,
          totalSentences: webbookSentences.length,
          attemptNumber,
          round: 1,
          elapsedSeconds
        })
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        console.error('webbook progress 저장 실패:', data.error || response.status)
        return false
      }
      // 동일 단어 비율 50% 미만(X)은 구두 연습으로 보지 않아 횟수에 가산하지 않음
      if (countsAsMicAttempt) {
        webbookAttemptNumberRef.current += 1
      }
      return true
    } catch (error) {
      console.error('webbook progress save error:', error)
      return false
    }
  }

  const handleWebbookSpeak = () => {
    if (currentWebbookSentence?.eng_sen) {
      speakEnglish(currentWebbookSentence.eng_sen)
    }
  }

  const processWebbookSpeechResult = async (spokenText) => {
    if (!currentWebbookSentence || showWebbookModal) return

    const correctAnswer = (currentWebbookSentence.eng_sen || '').trim()
    const userAnswer = spokenText.trim()
    const isCorrect = compareSpokenAnswer(spokenText, correctAnswer)
    const wordMatchRatio = calcSpokenWordMatchRatio(userAnswer, correctAnswer)
    // 정답이거나 동일 단어 비율 50% 이상일 때만 마이크 시도 횟수로 인정
    const countsAsMicAttempt = isCorrect || wordMatchRatio >= 0.5
    const attemptNumber = webbookAttemptNumberRef.current

    await saveWebbookProgress(currentWebbookSentence, userAnswer, isCorrect, { countsAsMicAttempt })
    speakEnglish(correctAnswer)

    if (isCorrect) {
      setWebbookModalType('success')
      setWebbookModalContent({ correctAnswer, userAnswer, attemptNumber, wordMatchRatio, countsAsMicAttempt })
    } else {
      setWebbookModalType('incorrect')
      setWebbookModalContent({ correctAnswer, userAnswer, attemptNumber, wordMatchRatio, countsAsMicAttempt })
    }
    setShowWebbookModal(true)
  }

  const handleWebbookMicClick = () => {
    if (!currentWebbookSentence || showWebbookModal || isWebbookListening) return

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!SpeechRecognition) {
      alert('이 브라우저에서는 음성 인식을 지원하지 않습니다. Chrome을 사용해주세요.')
      return
    }

    if (webbookRecognitionRef.current) {
      try {
        webbookRecognitionRef.current.stop()
      } catch {
        // ignore
      }
    }

    const recognition = new SpeechRecognition()
    recognition.lang = 'en-US'
    recognition.interimResults = false
    recognition.maxAlternatives = 1
    webbookRecognitionRef.current = recognition

    recognition.onstart = () => setIsWebbookListening(true)

    recognition.onresult = (event) => {
      const transcript = event.results[0][0].transcript
      setIsWebbookListening(false)
      processWebbookSpeechResult(transcript)
    }

    recognition.onerror = (event) => {
      setIsWebbookListening(false)
      if (event.error !== 'aborted' && event.error !== 'no-speech') {
        console.error('Speech recognition error:', event.error)
        alert('음성 인식에 실패했습니다. 마이크 권한을 확인하고 다시 시도해주세요.')
      }
    }

    recognition.onend = () => {
      setIsWebbookListening(false)
    }

    try {
      recognition.start()
    } catch (error) {
      setIsWebbookListening(false)
      console.error('Speech recognition start error:', error)
    }
  }

  const closeWebbookModal = () => {
    setShowWebbookModal(false)
    setWebbookModalType('')
    setWebbookModalContent({ correctAnswer: '', userAnswer: '', attemptNumber: 1, wordMatchRatio: 0, countsAsMicAttempt: false })
  }

  const handleWebbookSuccessConfirm = () => {
    setShowWebbookModal(false)
    setWebbookModalType('')
    setWebbookModalContent({ correctAnswer: '', userAnswer: '', attemptNumber: 1, wordMatchRatio: 0, countsAsMicAttempt: false })
    resetWebbookWrongAttempts()

    if (currentWebbookIndex < webbookSentences.length - 1) {
      setCurrentWebbookIndex((prev) => prev + 1)
      resetWebbookWrongAttempts()
    } else {
      setWebbookModalType('unitComplete')
      setShowWebbookModal(true)
    }
  }

  const returnToWebbookSelection = () => {
    setShowWebbookModal(false)
    setWebbookModalType('')
    resetWebbookPracticeState()
  }

  const clearBlockInterpretAdvance = () => {
    if (blockInterpretAdvanceRef.current) {
      clearTimeout(blockInterpretAdvanceRef.current)
      blockInterpretAdvanceRef.current = null
    }
  }

  const fetchBlockInterpretBooks = async () => {
    try {
      const response = await fetch(`${API_BASE}/blocks/books`)
      const data = await response.json()
      setBlockInterpretBooks(data.books || [])
    } catch (error) {
      console.error('Error fetching block interpret books:', error)
    }
  }

  const resetBlockInterpretSentence = (sentences, index) => {
    const parts = splitMeaningBlocks(sentences[index]?.english)
    setBlockInterpretIndex(index)
    setBlockInterpretAnswers(parts.map(() => ''))
    setBlockInterpretMarks(parts.map(() => ''))
    setBlockInterpretSentenceAnswer('')
    setBlockInterpretSentenceMark('')
    setBlockInterpretError('')
  }

  const handleBlockInterpretBookSelect = async (book) => {
    clearBlockInterpretAdvance()
    setSelectedBlockInterpretBook(book)
    setShowBlockInterpretBookDropdown(false)
    setSelectedBlockInterpretLesson('')
    setBlockInterpretLessons([])
    setBlockInterpretSentences([])
    setBlockInterpretTranslations([])
    setBlockInterpretAnswers([])
    setBlockInterpretMarks([])
    setBlockInterpretSentenceAnswer('')
    setBlockInterpretSentenceMark('')
    setBlockInterpretError('')
    setShowBlockInterpretComplete(false)
    setBlockInterpretChecking('')

    try {
      const response = await fetch(`${API_BASE}/blocks/lessons?book=${encodeURIComponent(book)}`)
      const data = await response.json()
      setBlockInterpretLessons(data.lessons || [])
    } catch (error) {
      console.error('Error fetching block interpret lessons:', error)
    }
  }

  const handleBlockInterpretLessonSelect = async (lesson) => {
    clearBlockInterpretAdvance()
    setSelectedBlockInterpretLesson(lesson)
    setShowBlockInterpretLessonDropdown(false)
    setBlockInterpretSentences([])
    setBlockInterpretTranslations([])
    setShowBlockInterpretComplete(false)
    setBlockInterpretChecking('')
    setBlockInterpretError('')

    try {
      const response = await fetch(
        `${API_BASE}/blocks/questions?book=${encodeURIComponent(selectedBlockInterpretBook)}&lesson=${encodeURIComponent(lesson)}`
      )
      const data = await response.json()
      const sentences = (data.questions || []).map((sentence) => ({
        id: sentence.id,
        book: sentence.book,
        lesson: sentence.lesson,
        sentence_number: sentence.sentence_number,
        english: sentence.english,
        korean_full: sentence.korean_full,
      }))
      setBlockInterpretSentences(sentences)
      if (sentences.length > 0) resetBlockInterpretSentence(sentences, 0)
    } catch (error) {
      console.error('Error fetching block interpret sentences:', error)
      setBlockInterpretError('문장을 불러오지 못했습니다')
    }
  }

  const updateBlockInterpretSlot = (index, raw) => {
    if (blockInterpretChecking) return
    const value = String(raw ?? '')
    if (value.includes('/')) {
      const pasted = value.split('/').map((part) => part.trim())
      setBlockInterpretAnswers((prev) => {
        const next = [...prev]
        pasted.forEach((part, offset) => {
          if (index + offset < next.length) next[index + offset] = part
        })
        return next
      })
      setBlockInterpretMarks((prev) => {
        const next = [...prev]
        pasted.forEach((_, offset) => {
          if (index + offset < next.length) next[index + offset] = ''
        })
        return next
      })
    } else {
      setBlockInterpretAnswers((prev) => prev.map((part, partIndex) => (partIndex === index ? value : part)))
      setBlockInterpretMarks((prev) => prev.map((mark, partIndex) => (partIndex === index ? '' : mark)))
    }
    setBlockInterpretSentenceMark('')
  }

  const checkBlockInterpretBlocks = async () => {
    const sentence = blockInterpretSentences[blockInterpretIndex]
    if (!sentence || blockInterpretChecking) return
    const englishBlocks = splitMeaningBlocks(sentence.english)
    const koreanBlocks = blockInterpretAnswers.map((part) => part.trim())

    setBlockInterpretChecking('blocks')
    setBlockInterpretError('')
    try {
      const response = await fetch(`${API_BASE}/blocks/interpret/blocks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ englishBlocks, koreanBlocks }),
      })
      const data = await response.json()
      if (!response.ok || !Array.isArray(data.correct) || data.correct.length !== englishBlocks.length) {
        setBlockInterpretError(data.error || '블럭 해석을 판정하지 못했습니다')
        return
      }
      setBlockInterpretMarks(data.correct.map((value) => (value ? 'correct' : 'wrong')))
    } catch (error) {
      console.error('Error checking block interpretation:', error)
      setBlockInterpretError('블럭 해석을 판정하지 못했습니다')
    } finally {
      setBlockInterpretChecking('')
    }
  }

  const checkBlockInterpretSentence = async () => {
    const sentence = blockInterpretSentences[blockInterpretIndex]
    const blocksReady = blockInterpretMarks.length > 0 && blockInterpretMarks.every((mark) => mark === 'correct')
    const korean = blockInterpretSentenceAnswer.trim()
    if (!sentence || !blocksReady || blockInterpretChecking || !korean || blockInterpretSentenceMark === 'correct') return

    setBlockInterpretChecking('sentence')
    setBlockInterpretError('')
    try {
      const response = await fetch(`${API_BASE}/blocks/interpret/sentence`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ english: sentence.english, korean }),
      })
      const data = await response.json()
      if (!response.ok || typeof data.correct !== 'boolean') {
        setBlockInterpretError(data.error || '문장 해석을 판정하지 못했습니다')
        return
      }
      if (!data.correct) {
        setBlockInterpretSentenceMark('wrong')
        return
      }

      setBlockInterpretSentenceMark('correct')
      setBlockInterpretTranslations((prev) => [...prev, sentence.korean_full || ''])
      const isLast = blockInterpretIndex >= blockInterpretSentences.length - 1
      if (isLast) {
        setShowBlockInterpretComplete(true)
        return
      }
      const nextIndex = blockInterpretIndex + 1
      clearBlockInterpretAdvance()
      blockInterpretAdvanceRef.current = setTimeout(() => {
        resetBlockInterpretSentence(blockInterpretSentences, nextIndex)
        blockInterpretAdvanceRef.current = null
      }, 700)
    } catch (error) {
      console.error('Error checking sentence interpretation:', error)
      setBlockInterpretError('문장 해석을 판정하지 못했습니다')
    } finally {
      setBlockInterpretChecking('')
    }
  }

  const currentBlockInterpret = blockInterpretSentences[blockInterpretIndex]
  const blockInterpretBlocksReady = blockInterpretMarks.length > 0
    && blockInterpretMarks.every((mark) => mark === 'correct')
  const blockInterpretPassage = blockInterpretSentences.map((sentence) => englishPassage(sentence.english)).filter(Boolean).join(' ')

  return (
    <div className="app-container">
      {/* 헤더 영역 */}
      <header className="header">
        <div className="logo">
          <svg 
            className="logo-icon" 
            viewBox="0 0 24 24" 
            fill="none" 
            xmlns="http://www.w3.org/2000/svg"
          >
            <path 
              d="M4 19.5C4 18.837 4.26339 18.2011 4.73223 17.7322C5.20107 17.2634 5.83696 17 6.5 17H20" 
              stroke="currentColor" 
              strokeWidth="2" 
              strokeLinecap="round" 
              strokeLinejoin="round"
            />
            <path 
              d="M6.5 2H20V22H6.5C5.83696 22 5.20107 21.7366 4.73223 21.2678C4.26339 20.7989 4 20.163 4 19.5V4.5C4 3.83696 4.26339 3.20107 4.73223 2.73223C5.20107 2.26339 5.83696 2 6.5 2Z" 
              stroke="currentColor" 
              strokeWidth="2" 
              strokeLinecap="round" 
              strokeLinejoin="round"
            />
            <path 
              d="M8 6H16" 
              stroke="currentColor" 
              strokeWidth="2" 
              strokeLinecap="round"
            />
            <path 
              d="M8 10H14" 
              stroke="currentColor" 
              strokeWidth="2" 
              strokeLinecap="round"
            />
          </svg>
          미닝블럭스
        </div>
        <nav className="tab-menu">
          <button
            className={`tab-button ${activeTab === 'quiz' ? 'active' : ''}`}
            onClick={() => setActiveTab('quiz')}
          >
            단어 맞추기
          </button>
          <button
            className={`tab-button ${activeTab === 'grammar' ? 'active' : ''}`}
            onClick={() => setActiveTab('grammar')}
          >
            문법 개념
          </button>
          <button
            className={`tab-button ${activeTab === 'webbook' ? 'active' : ''}`}
            onClick={() => setActiveTab('webbook')}
          >
            문법 체화
          </button>
          <button
            className={`tab-button ${activeTab === 'blockInterpret' ? 'active' : ''}`}
            onClick={() => setActiveTab('blockInterpret')}
          >
            블럭 해석
          </button>
          <button
            className={`tab-button ${activeTab === 'blockwriting' ? 'active' : ''}`}
            onClick={() => setActiveTab('blockwriting')}
          >
            블럭 영작
          </button>
          <button
            className={`tab-button ${activeTab === 'createProblem' ? 'active' : ''}`}
            onClick={() => setActiveTab('createProblem')}
          >
            문제 만들기
          </button>
          <button
            className={`tab-button ${activeTab === 'review' ? 'active' : ''}`}
            onClick={() => setActiveTab('review')}
          >
            수행 확인
          </button>
          {isAdmin && (
            <button
              className={`tab-button ${activeTab === 'admin' ? 'active' : ''}`}
              onClick={() => setActiveTab('admin')}
            >
              관리자
            </button>
          )}
        </nav>
      </header>

      {activeTab === 'quiz' && (
        <>
          {/* 설정 바 영역 */}
          <div className="settings-bar">
            {!isVerified ? (
              <div className="auth-form">
                <div className="auth-tabs">
                  <button 
                    className={`auth-tab ${authMode === 'login' ? 'active' : ''}`}
                    onClick={() => { setAuthMode('login'); setVerifyError(''); }}
                  >
                    로그인
                  </button>
                  <button 
                    className={`auth-tab ${authMode === 'register' ? 'active' : ''}`}
                    onClick={() => { setAuthMode('register'); setVerifyError(''); }}
                  >
                    회원가입
                  </button>
                </div>
                {authMode === 'register' && (
                  <div className="role-select">
                    <span className="role-select-label">신분</span>
                    <button
                      type="button"
                      className={`role-button ${signupRole === 'student' ? 'active' : ''}`}
                      onClick={() => { setSignupRole('student'); setVerifyError(''); }}
                    >
                      학생
                    </button>
                    <button
                      type="button"
                      className={`role-button ${signupRole === 'teacher' ? 'active' : ''}`}
                      onClick={() => { setSignupRole('teacher'); setVerifyError(''); }}
                    >
                      선생님
                    </button>
                  </div>
                )}
                <div className="auth-inputs">
                  {authMode === 'register' && (
                    <input
                      type="text"
                      className="auth-input"
                      placeholder="이름"
                      value={userName}
                      onChange={(e) => setUserName(e.target.value)}
                      onKeyPress={handleAuthKeyPress}
                    />
                  )}
                  <input
                    type="email"
                    className="auth-input"
                    placeholder="이메일"
                    value={userEmail}
                    onChange={(e) => setUserEmail(e.target.value)}
                    onKeyPress={handleAuthKeyPress}
                  />
                  <input
                    type="password"
                    className="auth-input"
                    placeholder="비밀번호"
                    value={userPassword}
                    onChange={(e) => setUserPassword(e.target.value)}
                    onKeyPress={handleAuthKeyPress}
                  />
                  {authMode === 'register' && signupRole === 'student' && (
                    <input
                      type="email"
                      className="auth-input"
                      placeholder="선생님 이메일"
                      value={teacherEmailInput}
                      onChange={(e) => setTeacherEmailInput(e.target.value)}
                      onKeyPress={handleAuthKeyPress}
                    />
                  )}
                  <button 
                    className="select-button primary" 
                    onClick={authMode === 'login' ? handleLogin : handleRegister}
                  >
                    {authMode === 'login' ? '로그인' : '회원가입'}
                  </button>
                </div>
                {verifyError && <span className="error-message">{verifyError}</span>}
              </div>
            ) : (
              <>
                <div className="user-info">
                  <span className="user-name">{userName}</span>
                  <button className="logout-button" onClick={handleLogout}>로그아웃</button>
                </div>
                
                <div className="dropdown-container">
                  <button 
                    className="select-button"
                    onClick={() => setShowBookDropdown(!showBookDropdown)}
                  >
                    {selectedBook || '단어장선택'}
                  </button>
                  {showBookDropdown && (
                    <div className="dropdown-menu">
                      {books.map((book, index) => (
                        <div 
                          key={index}
                          className="dropdown-item"
                          onClick={() => handleBookSelect(book)}
                        >
                          {book}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                
                <div className="radio-group">
                  <span className="radio-group-label">연습방법</span>
                  <div className="radio-option">
                    <input
                      type="radio"
                      id="korean"
                      name="practiceMethod"
                      value="korean"
                      checked={practiceMode === 'korean'}
                      onChange={(e) => setPracticeMode(e.target.value)}
                    />
                    <label htmlFor="korean">한국어</label>
                  </div>
                  <div className="radio-option">
                    <input
                      type="radio"
                      id="english"
                      name="practiceMethod"
                      value="english"
                      checked={practiceMode === 'english'}
                      onChange={(e) => setPracticeMode(e.target.value)}
                    />
                    <label htmlFor="english">영어</label>
                  </div>
                </div>

                <div className="radio-group">
                  <span className="radio-group-label">한국어답</span>
                  <div className="radio-option">
                    <input
                      type="radio"
                      id="oneOnly"
                      name="koreanAnswerType"
                      value="one"
                      checked={koreanAnswerType === 'one'}
                      onChange={(e) => setKoreanAnswerType(e.target.value)}
                    />
                    <label htmlFor="oneOnly">하나만</label>
                  </div>
                  <div className="radio-option">
                    <input
                      type="radio"
                      id="all"
                      name="koreanAnswerType"
                      value="all"
                      checked={koreanAnswerType === 'all'}
                      onChange={(e) => setKoreanAnswerType(e.target.value)}
                    />
                    <label htmlFor="all">전부다</label>
                  </div>
                </div>

                {selectedBook && units.length > 0 && (
                  <div className="dropdown-container">
                    <button 
                      className="select-button"
                      onClick={() => setShowUnitDropdown(!showUnitDropdown)}
                    >
                      {selectedUnit || '부분단원'}
                    </button>
                    {showUnitDropdown && (
                      <div className="dropdown-menu">
                        {units.map((unit, index) => (
                          <div 
                            key={index}
                            className="dropdown-item"
                            onClick={() => handleUnitSelect(unit)}
                          >
                            {unit}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>

          {/* 퀴즈 영역 */}
          <div className="quiz-area">
            {!isVerified ? (
              <div className="welcome-message">
                <h2>환영합니다!</h2>
                <p>이름을 입력하고 확인 버튼을 눌러주세요.</p>
              </div>
            ) : !isQuizStarted ? (
              <div className="welcome-message">
                <h2>단어장을 선택해주세요</h2>
                <p>단어장과 단원을 선택하면 학습이 시작됩니다.</p>
              </div>
            ) : isQuizFinished ? (
              <div className="quiz-complete">
                <h2>
                  {wrongWordsInRound.length === 0 
                    ? '🎉 모든 단어를 맞추셨습니다!' 
                    : `라운드 ${round} 완료!`}
                </h2>
                {wrongWordsInRound.length > 0 && (
                  <p className="wrong-count">틀린 단어: {wrongWordsInRound.length}개</p>
                )}
                <div className="complete-buttons">
                  {wrongWordsInRound.length > 0 && (
                    <button className="action-button primary" onClick={handleRetryWrong}>
                      틀린 것만 다시하기
                    </button>
                  )}
                  <button className="action-button" onClick={handleRestart}>
                    처음부터 다시하기
                  </button>
                </div>
              </div>
            ) : (
              <>
                {/* 문제 단어 */}
                <div className="question-word">
                  {getQuestionWord()}
                </div>

                {/* 힌트 (영어 모드일 때만 - 한국어 글자 수 표시) */}
                {practiceMode === 'english' && currentWord && (
                  <div className="korean-hint">
                    {getKoreanHint()}
                  </div>
                )}

                {/* 정답 입력 */}
                <div className="answer-input-container">
                  <input
                    ref={answerInputRef}
                    type="text"
                    className={`answer-input ${feedback?.type || ''}`}
                    placeholder={getPlaceholder()}
                    value={userAnswer}
                    onChange={(e) => setUserAnswer(e.target.value)}
                    onKeyPress={handleAnswerKeyPress}
                    onPaste={(e) => e.preventDefault()}
                    disabled={feedback !== null}
                    autoFocus
                  />
                </div>

                {/* 피드백 메시지 */}
                {feedback && (
                  <div className={`feedback ${feedback.type}`}>
                    <div>{feedback.message}</div>
                    {feedback.hint && feedback.type === 'incorrect' ? (
                      <div className="feedback-actions">
                        <div className="feedback-hint">{feedback.hint}</div>
                        <button
                          type="button"
                          className="feedback-next-button"
                          onClick={() => {
                            moveToNextWord()
                            answerInputRef.current?.focus()
                          }}
                        >
                          다음
                        </button>
                      </div>
                    ) : (
                      feedback.hint && <div className="feedback-hint">{feedback.hint}</div>
                    )}
                  </div>
                )}

                {/* 진행 상황 */}
                <div className="progress-info">
                  {isRetryMode ? (
                    <span>복습 라운드 {round}: {retryIndex + 1} / {retryWords.length}</span>
                  ) : (
                    <span>
                      라운드 {round}: {currentWordIndex + 1} / {words.length} 
                      {wrongWordsInRound.length > 0 && ` | 틀린 단어: ${wrongWordsInRound.length}개`}
                    </span>
                  )}
                </div>
              </>
            )}
          </div>
        </>
      )}

      {activeTab === 'review' && (
        <div className="review-container">
          {!isVerified ? (
            <div className="welcome-message">
              <h2>로그인이 필요합니다</h2>
              <p>"단어 맞추기" 탭에서 이름을 입력하고 로그인해주세요.</p>
            </div>
          ) : (
            <>
              {/* 수행 확인 서브 탭 */}
              <div className="admin-sub-tabs">
                <button
                  className={`sub-tab-button ${reviewSubTab === 'words' ? 'active' : ''}`}
                  onClick={() => setReviewSubTab('words')}
                >
                  단어 맞추기
                </button>
                <button
                  className={`sub-tab-button ${reviewSubTab === 'grammar' ? 'active' : ''}`}
                  onClick={() => setReviewSubTab('grammar')}
                >
                  문법 개념
                </button>
                <button
                  className={`sub-tab-button ${reviewSubTab === 'webbook' ? 'active' : ''}`}
                  onClick={() => setReviewSubTab('webbook')}
                >
                  문법 체화
                </button>
                <button
                  className={`sub-tab-button ${reviewSubTab === 'blocks' ? 'active' : ''}`}
                  onClick={() => setReviewSubTab('blocks')}
                >
                  블럭 영작
                </button>
              </div>

              {/* 필터 영역 */}
              <div className="filter-bar">
                {canViewOthers ? (
                  <select 
                    className="filter-select"
                    value={selectedUserId}
                    onChange={(e) => setSelectedUserId(e.target.value)}
                  >
                    <option value="">{isTeacher ? '학생' : '전체 사용자'}</option>
                    {allUsers.map(user => (
                      <option key={user.id} value={user.id}>{user.username}</option>
                    ))}
                  </select>
                ) : (
                  <span className="user-filter-label">내 학습 기록</span>
                )}
                
                <input
                  type="date"
                  className="filter-date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                />
              </div>

              {/* 단어 맞추기 수행 기록 */}
              {reviewSubTab === 'words' && (
                <>
                  {/* 통계 영역 */}
                  {progressStats && progressStats.totalWords > 0 && (
                    <div className="stats-card">
                      <div className="stat-item">
                        <span className="stat-label">총 문제</span>
                        <span className="stat-value">{progressStats.totalWords}</span>
                      </div>
                      <div className="stat-item">
                        <span className="stat-label">정답</span>
                        <span className="stat-value correct">{progressStats.correctCount}</span>
                      </div>
                      <div className="stat-item">
                        <span className="stat-label">오답</span>
                        <span className="stat-value incorrect">{progressStats.wrongCount}</span>
                      </div>
                      <div className="stat-item">
                        <span className="stat-label">정답률</span>
                        <span className={`stat-value ${progressStats.accuracy >= 80 ? 'high' : progressStats.accuracy >= 50 ? 'medium' : 'low'}`}>
                          {progressStats.accuracy}%
                        </span>
                      </div>
                    </div>
                  )}

                  {/* 수행 기록 목록 */}
                  <div className="records-container">
                    {isLoadingProgress ? (
                      <div className="loading">로딩 중...</div>
                    ) : progressRecords.length === 0 ? (
                      <div className="no-records">수행 기록이 없습니다</div>
                    ) : (
                      <table className="records-table">
                        <thead>
                          <tr>
                            {canViewOthers && <th>사용자</th>}
                            <th>단어장</th>
                            <th>단원</th>
                            <th>영어</th>
                            <th>한국어</th>
                            <th>오답</th>
                            <th>결과</th>
                            <th>라운드</th>
                            <th>일시</th>
                          </tr>
                        </thead>
                        <tbody>
                          {progressRecords.map(record => (
                            <tr key={record.id} className={record.is_correct ? 'correct-row' : 'incorrect-row'}>
                              {canViewOthers && <td>{record.username}</td>}
                              <td>{record.book_name}</td>
                              <td>{record.unit}</td>
                              <td>{record.english}</td>
                              <td>{record.korean}</td>
                              <td>{record.wrong_answer || '-'}</td>
                              <td>
                                <span className={`result-badge ${record.is_correct ? 'correct' : 'incorrect'}`}>
                                  {record.is_correct ? '정답' : '오답'}
                                </span>
                              </td>
                              <td>{record.round}</td>
                              <td>{formatDate(record.created_at)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </>
              )}

              {/* 문법 익히기 수행 기록 */}
              {reviewSubTab === 'grammar' && (
                <>
                  {/* 통계 영역 */}
                  {grammarProgressStats && grammarProgressStats.totalQuestions > 0 && (
                    <div className="stats-card">
                      <div className="stat-item">
                        <span className="stat-label">총 문제</span>
                        <span className="stat-value">{grammarProgressStats.totalQuestions}</span>
                      </div>
                      <div className="stat-item">
                        <span className="stat-label">정답</span>
                        <span className="stat-value correct">{grammarProgressStats.correctCount}</span>
                      </div>
                      <div className="stat-item">
                        <span className="stat-label">오답</span>
                        <span className="stat-value incorrect">{grammarProgressStats.wrongCount}</span>
                      </div>
                      <div className="stat-item">
                        <span className="stat-label">정답률</span>
                        <span className={`stat-value ${grammarProgressStats.accuracy >= 80 ? 'high' : grammarProgressStats.accuracy >= 50 ? 'medium' : 'low'}`}>
                          {grammarProgressStats.accuracy}%
                        </span>
                      </div>
                    </div>
                  )}

                  {/* 수행 기록 목록 */}
                  <div className="records-container">
                    {isLoadingGrammarProgress ? (
                      <div className="loading">로딩 중...</div>
                    ) : grammarProgressRecords.length === 0 ? (
                      <div className="no-records">수행 기록이 없습니다</div>
                    ) : (
                      <table className="records-table">
                        <thead>
                          <tr>
                            {canViewOthers && <th>사용자</th>}
                            <th>분류1</th>
                            <th>분류2</th>
                            <th>수준</th>
                            <th>문제</th>
                            <th>정답</th>
                            <th>오답</th>
                            <th>결과</th>
                            <th>라운드</th>
                            <th>일시</th>
                          </tr>
                        </thead>
                        <tbody>
                          {grammarProgressRecords.map(record => (
                            <tr key={record.id} className={record.is_correct ? 'correct-row' : 'incorrect-row'}>
                              {canViewOthers && <td>{record.username}</td>}
                              <td>{record.category1 || '-'}</td>
                              <td>{record.category2 || '-'}</td>
                              <td>{record.level || '-'}</td>
                              <td className="question-cell">{record.question ? (record.question.length > 30 ? record.question.substring(0, 30) + '...' : record.question) : '-'}</td>
                              <td>{record.correct_answer || '-'}</td>
                              <td>{record.wrong_answer || '-'}</td>
                              <td>
                                <span className={`result-badge ${record.is_correct ? 'correct' : 'incorrect'}`}>
                                  {record.is_correct ? '정답' : '오답'}
                                </span>
                              </td>
                              <td>{record.round}</td>
                              <td>{formatDate(record.created_at)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </>
              )}

              {/* 블럭 영작 수행 기록 */}
              {reviewSubTab === 'blocks' && (
                <>
                  {/* 통계 영역 */}
                  {blocksProgressStats && blocksProgressStats.totalQuestions > 0 && (
                    <div className="stats-card">
                      <div className="stat-item">
                        <span className="stat-label">총 문제</span>
                        <span className="stat-value">{blocksProgressStats.totalQuestions}</span>
                      </div>
                      <div className="stat-item">
                        <span className="stat-label">정답</span>
                        <span className="stat-value correct">{blocksProgressStats.correctCount}</span>
                      </div>
                      <div className="stat-item">
                        <span className="stat-label">오답</span>
                        <span className="stat-value incorrect">{blocksProgressStats.wrongCount}</span>
                      </div>
                      <div className="stat-item">
                        <span className="stat-label">정답률</span>
                        <span className={`stat-value ${blocksProgressStats.accuracy >= 80 ? 'high' : blocksProgressStats.accuracy >= 50 ? 'medium' : 'low'}`}>
                          {blocksProgressStats.accuracy}%
                        </span>
                      </div>
                    </div>
                  )}

                  {/* 수행 기록 목록 */}
                  <div className="records-container">
                    {isLoadingBlocksProgress ? (
                      <div className="loading">로딩 중...</div>
                    ) : blocksProgressRecords.length === 0 ? (
                      <div className="no-records">수행 기록이 없습니다</div>
                    ) : (
                      <table className="records-table">
                        <thead>
                          <tr>
                            {canViewOthers && <th>사용자</th>}
                            <th>책</th>
                            <th>과</th>
                            <th>영어문장</th>
                            <th>문장번호</th>
                            <th>오답</th>
                            <th>결과</th>
                            <th>일시</th>
                          </tr>
                        </thead>
                        <tbody>
                          {blocksProgressRecords.map(record => (
                            <tr key={record.id} className={record.is_correct ? 'correct-row' : 'incorrect-row'}>
                              {canViewOthers && <td>{record.username}</td>}
                              <td>{record.book || '-'}</td>
                              <td>{record.lesson || '-'}</td>
                              <td className="question-cell">{record.english ? (record.english.length > 50 ? record.english.substring(0, 50) + '...' : record.english) : '-'}</td>
                              <td>{record.sentence_number ?? '-'}</td>
                              <td>{record.wrong_answer || '-'}</td>
                              <td>
                                <span className={`result-badge ${record.is_correct ? 'correct' : 'incorrect'}`}>
                                  {record.is_correct ? '정답' : '오답'}
                                </span>
                              </td>
                              <td>{formatDate(record.created_at)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </>
              )}

              {/* web book 수행 기록 */}
              {reviewSubTab === 'webbook' && (
                <>
                  {webbookProgressStats && webbookProgressStats.totalQuestions > 0 && (
                    <div className="stats-card">
                      <div className="stat-item">
                        <span className="stat-label">총 문제</span>
                        <span className="stat-value">{webbookProgressStats.totalQuestions}</span>
                      </div>
                      <div className="stat-item">
                        <span className="stat-label">정답</span>
                        <span className="stat-value correct">{webbookProgressStats.correctCount}</span>
                      </div>
                      <div className="stat-item">
                        <span className="stat-label">오답</span>
                        <span className="stat-value incorrect">{webbookProgressStats.wrongCount}</span>
                      </div>
                      <div className="stat-item">
                        <span className="stat-label">정답률</span>
                        <span className={`stat-value ${webbookProgressStats.accuracy >= 80 ? 'high' : webbookProgressStats.accuracy >= 50 ? 'medium' : 'low'}`}>
                          {webbookProgressStats.accuracy}%
                        </span>
                      </div>
                    </div>
                  )}

                  <div className="records-container">
                    {isLoadingWebbookProgress ? (
                      <div className="loading">로딩 중...</div>
                    ) : webbookProgressRecords.length === 0 ? (
                      <div className="no-records">수행 기록이 없습니다</div>
                    ) : (
                      <table className="records-table">
                        <thead>
                          <tr>
                            {canViewOthers && <th>사용자</th>}
                            <th>책</th>
                            <th>장</th>
                            <th>단원</th>
                            <th>한국어</th>
                            <th>영어</th>
                            <th>오답</th>
                            <th>결과</th>
                            <th>시도</th>
                            <th>일시</th>
                          </tr>
                        </thead>
                        <tbody>
                          {webbookProgressRecords.map(record => (
                            <tr key={record.id} className={record.is_correct ? 'correct-row' : 'incorrect-row'}>
                              {canViewOthers && <td>{record.username}</td>}
                              <td>{record.book || '-'}</td>
                              <td>{record.section || '-'}</td>
                              <td>{record.unit || '-'}</td>
                              <td className="question-cell">{record.kor_sen ? (record.kor_sen.length > 30 ? record.kor_sen.substring(0, 30) + '...' : record.kor_sen) : '-'}</td>
                              <td className="question-cell">{record.eng_sen ? (record.eng_sen.length > 40 ? record.eng_sen.substring(0, 40) + '...' : record.eng_sen) : '-'}</td>
                              <td>{record.wrong_answer || '-'}</td>
                              <td>
                                <span className={`result-badge ${record.is_correct ? 'correct' : 'incorrect'}`}>
                                  {record.is_correct ? '정답' : '오답'}
                                </span>
                              </td>
                              <td>{record.attempt_number ?? '-'}</td>
                              <td>{formatDate(record.created_at)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </>
              )}
            </>
          )}
        </div>
      )}

      {activeTab === 'grammar' && (
        <div className="grammar-container">
          {!isVerified ? (
            <div className="welcome-message">
              <h2>로그인이 필요합니다</h2>
              <p>"단어 맞추기" 탭에서 로그인해주세요.</p>
            </div>
          ) : (
            <>
              {/* 설정 바 영역 */}
              <div className="settings-bar">
                <div className="user-info">
                  <span className="user-name">{userName}</span>
                </div>
                
                {/* 분류1 드롭다운 */}
                <div className="dropdown-container">
                  <button 
                    className="select-button"
                    onClick={() => setShowGrammarCategory1Dropdown(!showGrammarCategory1Dropdown)}
                  >
                    {selectedGrammarCategory1 || '분류1'}
                  </button>
                  {showGrammarCategory1Dropdown && (
                    <div className="dropdown-menu">
                      {grammarCategory1List.map((item, index) => (
                        <div 
                          key={index}
                          className="dropdown-item"
                          onClick={() => handleGrammarCategory1Select(item)}
                        >
                          {item}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* 분류2 드롭다운 */}
                {selectedGrammarCategory1 && grammarCategory2List.length > 0 && (
                  <div className="dropdown-container">
                    <button 
                      className="select-button"
                      onClick={() => setShowGrammarCategory2Dropdown(!showGrammarCategory2Dropdown)}
                    >
                      {selectedGrammarCategory2 || '분류2'}
                    </button>
                    {showGrammarCategory2Dropdown && (
                      <div className="dropdown-menu">
                        {grammarCategory2List.map((item, index) => (
                          <div 
                            key={index}
                            className="dropdown-item"
                            onClick={() => handleGrammarCategory2Select(item)}
                          >
                            {item}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* 수준 드롭다운 */}
                {selectedGrammarCategory2 && grammarLevelList.length > 0 && (
                  <div className="dropdown-container">
                    <button 
                      className="select-button"
                      onClick={() => setShowGrammarLevelDropdown(!showGrammarLevelDropdown)}
                    >
                      {selectedGrammarLevel || '수준'}
                    </button>
                    {showGrammarLevelDropdown && (
                      <div className="dropdown-menu">
                        {grammarLevelList.map((item, index) => (
                          <div 
                            key={index}
                            className="dropdown-item"
                            onClick={() => handleGrammarLevelSelect(item)}
                          >
                            {item}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* 지시사항 드롭다운 */}
                {selectedGrammarLevel && grammarInstructionList.length > 0 && (
                  <div className="dropdown-container">
                    <button 
                      className="select-button instruction-button"
                      onClick={() => setShowGrammarInstructionDropdown(!showGrammarInstructionDropdown)}
                    >
                      {selectedGrammarInstruction ? (selectedGrammarInstruction.length > 20 ? selectedGrammarInstruction.substring(0, 20) + '...' : selectedGrammarInstruction) : '지시사항'}
                    </button>
                    {showGrammarInstructionDropdown && (
                      <div className="dropdown-menu instruction-dropdown">
                        {grammarInstructionList.map((item, index) => (
                          <div 
                            key={index}
                            className="dropdown-item"
                            onClick={() => handleGrammarInstructionSelect(item)}
                          >
                            {item}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* 문법 문제 영역 */}
              <div className="grammar-area">
                {!isGrammarQuizStarted ? (
                  <div className="welcome-message">
                    <h2>문법 학습을 시작하세요</h2>
                    <p>분류1 → 분류2 → 수준 → 지시사항을 순서대로 선택해주세요.</p>
                  </div>
                ) : isGrammarQuizFinished ? (
                  <div className="quiz-complete">
                    <h2>
                      {wrongGrammarQuestionsInRound.length === 0 
                        ? '모든 문제를 맞추셨습니다!' 
                        : `라운드 ${grammarRound} 완료!`}
                    </h2>
                    {wrongGrammarQuestionsInRound.length > 0 && (
                      <p className="wrong-count">틀린 문제: {wrongGrammarQuestionsInRound.length}개</p>
                    )}
                    <div className="complete-buttons">
                      {wrongGrammarQuestionsInRound.length > 0 && (
                        <button className="action-button primary" onClick={handleGrammarRetryWrong}>
                          틀린 것만 다시하기
                        </button>
                      )}
                      <button className="action-button" onClick={handleGrammarRestart}>
                        처음부터 다시하기
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    {/* 분류 내 전체 문항 지시 사항 영역 - instruction 필드만 표시 */}
                    <div className="grammar-instruction">
                      <p style={{ whiteSpace: 'pre-line' }}>
                        {selectedGrammarInstruction?.replace(/\\n/g, '\n')}
                      </p>
                    </div>

                    {/* 단일 문항 내용을 보여주는 영역 - question 필드만 표시 */}
                    <div className="grammar-question">
                      <p className="question-number">
                        {isGrammarRetryMode 
                          ? `복습 라운드 ${grammarRound}: ${grammarRetryIndex + 1} / ${grammarRetryQuestions.length}`
                          : `문제 ${currentGrammarQuestionIndex + 1} / ${grammarQuestions.length}`}
                      </p>
                      <p className="question-text" style={{ whiteSpace: 'pre-line' }}>
                        {currentGrammarQuestion?.question?.replace(/\\n/g, '\n')}
                      </p>
                    </div>

                    {/* 정답 입력 영역 */}
                    <div className="grammar-answer-container">
                      <input
                        ref={grammarAnswerInputRef}
                        type="text"
                        className={`answer-input ${grammarFeedback?.type || ''}`}
                        placeholder="정답 입력"
                        value={grammarAnswer}
                        onChange={(e) => setGrammarAnswer(e.target.value)}
                        onKeyPress={handleGrammarAnswerKeyPress}
                        onPaste={(e) => e.preventDefault()}
                        disabled={grammarFeedback !== null}
                        autoFocus
                      />
                      <button 
                        className="check-button"
                        onClick={checkGrammarAnswer}
                        disabled={grammarFeedback !== null || !grammarAnswer.trim()}
                      >
                        확인
                      </button>
                    </div>

                    {/* 피드백 메시지 */}
                    {grammarFeedback && (
                      <div className={`feedback ${grammarFeedback.type}`}>
                        <div>{grammarFeedback.message}</div>
                      </div>
                    )}

                    {/* 진행 상황 표시 */}
                    <div className="progress-info">
                      {isGrammarRetryMode ? (
                        <span>복습 라운드 {grammarRound}: {grammarRetryIndex + 1} / {grammarRetryQuestions.length}</span>
                      ) : (
                        <span>
                          라운드 {grammarRound}: {currentGrammarQuestionIndex + 1} / {grammarQuestions.length}
                          {wrongGrammarQuestionsInRound.length > 0 && ` | 틀린 문제: ${wrongGrammarQuestionsInRound.length}개`}
                        </span>
                      )}
                    </div>
                  </>
                )}
              </div>

              {/* 오답 모달 */}
              {showGrammarModal && (
                <div className="modal-overlay" onClick={closeGrammarModal}>
                  <div className="modal-content" onClick={(e) => e.stopPropagation()}>
                    <h3>오답입니다</h3>
                    <div className="modal-answer">
                      <p className="label">정답:</p>
                      <p className="correct-answer">{grammarModalContent.correctAnswer}</p>
                    </div>
                    <p className="modal-hint">Enter 키 또는 확인 버튼을 눌러 계속하세요</p>
                    <button className="modal-button" onClick={closeGrammarModal}>
                      확인
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {activeTab === 'blockInterpret' && (
        <div className="block-interpret-container">
          {!isVerified ? (
            <div className="welcome-message">
              <h2>로그인이 필요합니다</h2>
              <p>"단어 맞추기" 탭에서 로그인해주세요.</p>
            </div>
          ) : (
            <>
              <div className="settings-bar block-interpret-settings">
                <div className="user-info">
                  <span className="user-name">{userName}</span>
                </div>
                <div className="dropdown-container">
                  <button
                    className="select-button"
                    onClick={() => setShowBlockInterpretBookDropdown(!showBlockInterpretBookDropdown)}
                  >
                    {selectedBlockInterpretBook || '책'}
                  </button>
                  {showBlockInterpretBookDropdown && (
                    <div className="dropdown-menu">
                      {blockInterpretBooks.map((item) => (
                        <div
                          key={item}
                          className="dropdown-item"
                          onClick={() => handleBlockInterpretBookSelect(item)}
                        >
                          {item}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                {selectedBlockInterpretBook && blockInterpretLessons.length > 0 && (
                  <div className="dropdown-container">
                    <button
                      className="select-button"
                      onClick={() => setShowBlockInterpretLessonDropdown(!showBlockInterpretLessonDropdown)}
                    >
                      {selectedBlockInterpretLesson || '레슨'}
                    </button>
                    {showBlockInterpretLessonDropdown && (
                      <div className="dropdown-menu">
                        {blockInterpretLessons.map((item) => (
                          <div
                            key={item}
                            className="dropdown-item"
                            onClick={() => handleBlockInterpretLessonSelect(item)}
                          >
                            {item}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {!currentBlockInterpret ? (
                <div className="welcome-message">
                  <h2>블럭 해석을 시작하세요</h2>
                  <p>책과 레슨을 선택해주세요.</p>
                </div>
              ) : (
                <div className="block-interpret-board">
                  <section className="block-interpret-card">
                    <h2 className="block-interpret-title">
                      {selectedBlockInterpretBook} {selectedBlockInterpretLesson}
                    </h2>
                    <div className="block-interpret-english">
                      {currentBlockInterpret.english}
                    </div>
                    <p className="block-interpret-label">블럭 해석</p>
                    <div className="block-interpret-slots">
                      {blockInterpretAnswers.map((answer, index) => (
                        <span key={index} className="block-interpret-slot-wrap">
                          {index > 0 && <span className="block-interpret-slash"> / </span>}
                          <input
                            className={`block-interpret-slot ${blockInterpretMarks[index] || ''}`}
                            value={answer}
                            onChange={(e) => updateBlockInterpretSlot(index, e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault()
                                checkBlockInterpretBlocks()
                              }
                            }}
                            disabled={blockInterpretChecking === 'blocks'}
                            aria-label={`블럭 ${index + 1}`}
                          />
                        </span>
                      ))}
                    </div>
                    <button
                      className="check-button block-interpret-check"
                      onClick={checkBlockInterpretBlocks}
                      disabled={blockInterpretChecking === 'blocks' || blockInterpretAnswers.every((part) => !part.trim())}
                    >
                      {blockInterpretChecking === 'blocks' ? '확인 중...' : '확인'}
                    </button>
                    <p className="block-interpret-progress">
                      문장 : {blockInterpretIndex + 1} / {blockInterpretSentences.length}
                    </p>
                    <p className="block-interpret-label">문장 해석 (문장이 길다면 짧게 요약)</p>
                    <textarea
                      ref={blockInterpretSentenceRef}
                      className={`block-interpret-sentence ${blockInterpretSentenceMark}`}
                      value={blockInterpretSentenceAnswer}
                      onChange={(e) => setBlockInterpretSentenceAnswer(e.target.value)}
                      disabled={!blockInterpretBlocksReady || blockInterpretChecking === 'sentence' || showBlockInterpretComplete || blockInterpretSentenceMark === 'correct'}
                    />
                    <button
                      className="check-button block-interpret-check"
                      onClick={checkBlockInterpretSentence}
                      disabled={!blockInterpretBlocksReady || blockInterpretChecking === 'sentence' || !blockInterpretSentenceAnswer.trim() || showBlockInterpretComplete || blockInterpretSentenceMark === 'correct'}
                    >
                      {blockInterpretChecking === 'sentence' ? '확인 중...' : '확인'}
                    </button>
                    {blockInterpretError && <p className="block-interpret-error">{blockInterpretError}</p>}
                  </section>
                  <section className="block-interpret-side">
                    <div className="block-interpret-passage">{blockInterpretPassage}</div>
                    <div className="block-interpret-translations">
                      {blockInterpretTranslations.map((text, index) => (
                        <p key={index}>{text}</p>
                      ))}
                    </div>
                  </section>
                </div>
              )}

              {showBlockInterpretComplete && (
                <div className="modal-overlay">
                  <div className="modal-content block-interpret-complete" onClick={(e) => e.stopPropagation()}>
                    <h3 className="success-title">축하합니다!</h3>
                    <p className="block-interpret-complete-text">
                      {selectedBlockInterpretLesson} 문장을 모두 해석했습니다.
                    </p>
                    <button className="modal-button success" onClick={() => setShowBlockInterpretComplete(false)}>
                      확인
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {activeTab === 'blockwriting' && (
        <div className="blockwriting-container">
          {!isVerified ? (
            <div className="welcome-message">
              <h2>로그인이 필요합니다</h2>
              <p>"단어 맞추기" 탭에서 로그인해주세요.</p>
            </div>
          ) : (
            <>
              {/* 설정 바 영역 */}
              <div className="settings-bar blockwriting-settings">
                <div className="user-info">
                  <span className="user-name">{userName}</span>
                </div>
                
                {/* 책 드롭다운 */}
                <div className="dropdown-container">
                  <button 
                    className="select-button"
                    onClick={() => setShowBlockwritingBookDropdown(!showBlockwritingBookDropdown)}
                  >
                    {selectedBlockwritingBook || '책'}
                  </button>
                  {showBlockwritingBookDropdown && (
                    <div className="dropdown-menu">
                      {blockwritingBooks.map((item, index) => (
                        <div 
                          key={index}
                          className="dropdown-item"
                          onClick={() => handleBlockwritingBookSelect(item)}
                        >
                          {item}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* 과 드롭다운 */}
                {selectedBlockwritingBook && blockwritingLessons.length > 0 && (
                  <div className="dropdown-container">
                    <button 
                      className="select-button"
                      onClick={() => setShowBlockwritingLessonDropdown(!showBlockwritingLessonDropdown)}
                    >
                      {selectedBlockwritingLesson || '과'}
                    </button>
                    {showBlockwritingLessonDropdown && (
                      <div className="dropdown-menu">
                        {blockwritingLessons.map((item, index) => (
                          <div 
                            key={index}
                            className="dropdown-item"
                            onClick={() => handleBlockwritingLessonSelect(item)}
                          >
                            {item}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* 문장번호 드롭다운 */}
                {selectedBlockwritingLesson && blockwritingSentenceNumbers.length > 0 && (
                  <div className="dropdown-container">
                    <button 
                      className="select-button"
                      onClick={() => setShowBlockwritingSentenceNumberDropdown(!showBlockwritingSentenceNumberDropdown)}
                    >
                      {selectedBlockwritingSentenceNumber || '문장번호'}
                    </button>
                    {showBlockwritingSentenceNumberDropdown && (
                      <div className="dropdown-menu">
                        <div 
                          className="dropdown-item"
                          onClick={() => handleBlockwritingStartAll()}
                        >
                          전체
                        </div>
                        {blockwritingSentenceNumbers.map((item, index) => (
                          <div 
                            key={index}
                            className="dropdown-item"
                            onClick={() => handleBlockwritingSentenceNumberSelect(item)}
                          >
                            {item}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* 블럭 영작 문제 영역 */}
              <div className="blockwriting-area">
                {!isBlockwritingStarted ? (
                  <div className="welcome-message">
                    <h2>블럭 영작을 시작하세요</h2>
                    <p>책 → 과 → 문장번호를 순서대로 선택해주세요.</p>
                  </div>
                ) : (
                  <>
                    {/* ⑨-1, ⑨-5: 한글 블럭 표시 - 현재 블럭은 빨간색, 완료된 블럭은 파란색 */}
                    {showKoreanBlocks && (
                      <div className="blockwriting-korean-blocks">
                        {koreanBlocks.map((block, index) => (
                          <span 
                            key={index}
                            className={`unit-block ${
                              completedBlocks.includes(index) 
                                ? 'completed' 
                                : index === currentUnitBlockIndex 
                                  ? 'current' 
                                  : ''
                            }`}
                          >
                            {block}
                            {index < koreanBlocks.length - 1 && ' / '}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* ⑨-2: 한글 전체 문장 표시 (볼드) */}
                    <div className="blockwriting-korean-full">
                      {currentBlockwritingQuestion?.korean_full}
                    </div>

                    {/* 진행 상황 */}
                    <div className="blockwriting-progress">
                      {blockwritingPhase === 'block' ? (
                        <span>단위 블럭: {currentUnitBlockIndex + 1} / {koreanBlocks.length}</span>
                      ) : (
                        <span>전체 문장 영작</span>
                      )}
                      <span className="sentence-progress"> | 문장: {currentBlockwritingIndex + 1} / {blockwritingQuestions.length}</span>
                    </div>

                    {/* 정답 입력 영역 */}
                    <div className="blockwriting-answer-container">
                      <input
                        ref={blockwritingAnswerInputRef}
                        type="text"
                        className="blockwriting-answer-input"
                        placeholder={blockwritingPhase === 'block' 
                          ? `"${koreanBlocks[currentUnitBlockIndex] || ''}" 에 해당하는 영어를 입력하세요`
                          : '전체 영어 문장을 입력하세요'
                        }
                        value={blockwritingAnswer}
                        onChange={(e) => setBlockwritingAnswer(e.target.value)}
                        onKeyPress={handleBlockwritingAnswerKeyPress}
                        disabled={showBlockwritingModal}
                        autoFocus
                      />
                    </div>

                    {/* 확인 버튼 */}
                    <div className="blockwriting-button-container">
                      <button 
                        className="check-button"
                        onClick={checkBlockwritingAnswer}
                        disabled={!blockwritingAnswer.trim() || showBlockwritingModal}
                      >
                        확인
                      </button>
                      <button 
                        className="action-button"
                        onClick={handleBlockwritingRestart}
                      >
                        다시하기
                      </button>
                    </div>
                  </>
                )}
              </div>

              {/* 블럭영작 모달 */}
              {showBlockwritingModal && (
                <div className="modal-overlay">
                  <div className="modal-content" onClick={(e) => e.stopPropagation()}>
                    {/* 오답 모달 */}
                    {blockwritingModalType === 'incorrect' && (
                      <>
                        <h3>오답입니다</h3>
                        <div className="modal-answer">
                          <p className="label">정답:</p>
                          <p className="correct-answer">{blockwritingModalContent.correctAnswer}</p>
                        </div>
                        <p className="modal-hint">정답을 확인하고 다시 입력해주세요</p>
                        <button className="modal-button" onClick={closeBlockwritingModal}>
                          확인
                        </button>
                      </>
                    )}

                    {/* 성공 모달 */}
                    {blockwritingModalType === 'success' && (
                      <>
                        <h3 className="success-title">정답입니다!</h3>
                        <div className="modal-answer success">
                          <p className="label">완성된 문장:</p>
                          <p className="correct-answer">{blockwritingModalContent.correctAnswer}</p>
                        </div>
                        <button className="modal-button success" onClick={handleBlockwritingSuccessConfirm}>
                          확인
                        </button>
                      </>
                    )}

                    {/* 과 완료 모달 */}
                    {blockwritingModalType === 'lessonComplete' && (
                      <>
                        <h3>{selectedBlockwritingLesson ? `${selectedBlockwritingLesson}의 마지막 문장을 끝냈습니다.` : '과의 마지막 문장을 끝냈습니다.'}</h3>
                        <button className="modal-button success" onClick={returnToBlockwritingSelection}>
                          확인
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {activeTab === 'webbook' && (
        <div className="webbook-container">
          {!isVerified ? (
            <div className="welcome-message">
              <h2>로그인이 필요합니다</h2>
              <p>"단어 맞추기" 탭에서 로그인해주세요.</p>
            </div>
          ) : (
            <>
              <div className="settings-bar webbook-settings">
                <div className="user-info">
                  <span className="user-name">{userName}</span>
                </div>

                <div className="dropdown-container">
                  <button
                    className="select-button"
                    onClick={() => setShowWebbookBookDropdown(!showWebbookBookDropdown)}
                  >
                    {selectedWebbookBook || '책'}
                  </button>
                  {showWebbookBookDropdown && (
                    <div className="dropdown-menu">
                      {webbookBooks.map((item, index) => (
                        <div
                          key={index}
                          className="dropdown-item"
                          onClick={() => handleWebbookBookSelect(item)}
                        >
                          {item}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {selectedWebbookBook && webbookSections.length > 0 && (
                  <div className="dropdown-container">
                    <button
                      className="select-button"
                      onClick={() => setShowWebbookSectionDropdown(!showWebbookSectionDropdown)}
                    >
                      {selectedWebbookSection || '장'}
                    </button>
                    {showWebbookSectionDropdown && (
                      <div className="dropdown-menu">
                        {webbookSections.map((item, index) => (
                          <div
                            key={index}
                            className="dropdown-item"
                            onClick={() => handleWebbookSectionSelect(item)}
                          >
                            {item}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {selectedWebbookSection && webbookUnits.length > 0 && (
                  <div className="dropdown-container">
                    <button
                      className="select-button"
                      onClick={() => setShowWebbookUnitDropdown(!showWebbookUnitDropdown)}
                    >
                      {selectedWebbookUnit || '단원'}
                    </button>
                    {showWebbookUnitDropdown && (
                      <div className="dropdown-menu">
                        {webbookUnits.map((item, index) => (
                          <div
                            key={index}
                            className="dropdown-item"
                            onClick={() => handleWebbookUnitSelect(item)}
                          >
                            {item}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="webbook-area">
                {!isWebbookStarted ? (
                  <div className="welcome-message">
                    <h2>동일 패턴의 여러 문장을 듣고, 소리내어 따라 읽으면서 문법 패턴을 체화시키세요.</h2>
                    <p>책 → 장 → 단원을 순서대로 선택해주세요.</p>
                  </div>
                ) : (
                  <>
                    <div className="webbook-card">
                      <p className="webbook-korean">{currentWebbookSentence?.kor_sen}</p>
                    </div>

                    <div className="webbook-progress">
                      문장: {currentWebbookIndex + 1} / {webbookSentences.length}
                    </div>

                    <div className="webbook-controls">
                      <button
                        type="button"
                        className="webbook-control-button speaker"
                        onClick={handleWebbookSpeak}
                        disabled={showWebbookModal}
                        title="영어 문장 듣기"
                      >
                        🔊
                      </button>
                      <button
                        type="button"
                        className={`webbook-control-button mic ${isWebbookListening ? 'listening' : ''}`}
                        onClick={handleWebbookMicClick}
                        disabled={showWebbookModal || !webbookSpeechSupported}
                        title={webbookSpeechSupported ? '영어로 따라 말하기' : '음성 인식 미지원'}
                      >
                        {isWebbookListening ? '...' : '🎤'}
                      </button>
                    </div>

                    {!webbookSpeechSupported && (
                      <p className="webbook-hint">음성 인식은 Chrome 브라우저에서 사용할 수 있습니다.</p>
                    )}
                    {isWebbookListening && (
                      <p className="webbook-hint listening">듣고 있습니다. 영어로 말해주세요...</p>
                    )}
                  </>
                )}
              </div>

              {showWebbookModal && (
                <div className="modal-overlay">
                  <div className="modal-content" onClick={(e) => e.stopPropagation()}>
                    {webbookModalType === 'incorrect' && (
                      <>
                        <h3>오답입니다</h3>
                        <div className="modal-answer">
                          <p className="label">내가 말한 내용:</p>
                          <p className="incorrect-answer">{webbookModalContent.userAnswer || '(인식되지 않음)'}</p>
                          <p className="label">정답:</p>
                          <p className="correct-answer">{webbookModalContent.correctAnswer}</p>
                        </div>
                        <p className="modal-hint">스피커로 다시 듣고 마이크로 다시 시도해주세요</p>
                        <div className="webbook-incorrect-actions">
                          <div className="webbook-retry-row">
                            <button className="modal-button" onClick={closeWebbookModal}>
                              다시 시도
                            </button>
                            {(webbookModalContent.wordMatchRatio ?? 0) < 0.5 ? (
                              <span className="webbook-match-indicator low" title="정답과 동일 단어 비율 50% 미만" aria-label="동일 단어 비율 부족">
                                X
                              </span>
                            ) : (
                              <span className="webbook-match-indicator attempts" title="마이크 시도 횟수">
                                {webbookModalContent.attemptNumber}회
                              </span>
                            )}
                          </div>
                          {webbookModalContent.countsAsMicAttempt && webbookModalContent.attemptNumber >= 10 && (
                            <button
                              className="modal-button webbook-skip-button"
                              onClick={handleWebbookSuccessConfirm}
                            >
                              다음 문장으로
                            </button>
                          )}
                        </div>
                      </>
                    )}

                    {webbookModalType === 'success' && (
                      <>
                        <h3 className="success-title">정답입니다!</h3>
                        <div className="modal-answer success">
                          <p className="label">완성된 문장:</p>
                          <p className="correct-answer">{webbookModalContent.correctAnswer}</p>
                        </div>
                        <button className="modal-button success" onClick={handleWebbookSuccessConfirm}>
                          다음
                        </button>
                      </>
                    )}

                    {webbookModalType === 'unitComplete' && (
                      <>
                        <h3>{selectedWebbookUnit ? `${selectedWebbookUnit}의 마지막 문장을 끝냈습니다.` : '단원의 마지막 문장을 끝냈습니다.'}</h3>
                        <button className="modal-button success" onClick={returnToWebbookSelection}>
                          확인
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {activeTab === 'createProblem' && (
        <div className="create-problem-container">
          {!isVerified ? (
            <div className="welcome-message">
              <h2>로그인이 필요합니다</h2>
              <p>"단어 맞추기" 탭에서 로그인해주세요.</p>
            </div>
          ) : (
            <>
              <div className="settings-bar">
                <div className="user-info">
                  <span className="user-name">{userName}</span>
                </div>
                <div className="dropdown-container">
                  <button
                    className="select-button"
                    onClick={() => setShowExamSchoolDropdown(!showExamSchoolDropdown)}
                  >
                    {selectedExamSchool || '학교선택'}
                  </button>
                  {showExamSchoolDropdown && (
                    <div className="dropdown-menu">
                      {examSchools.length === 0 ? (
                        <div className="dropdown-item">등록된 학교가 없습니다</div>
                      ) : (
                        examSchools.map((school) => (
                          <div
                            key={school}
                            className="dropdown-item"
                            onClick={() => handleExamSchoolSelect(school)}
                          >
                            {school}
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
                {selectedExamSchool && (
                  <div className="dropdown-container">
                    <button
                      className="select-button"
                      onClick={() => setShowExamSheetDropdown(!showExamSheetDropdown)}
                    >
                      {selectedExamSheet || '시기별시험지'}
                    </button>
                    {showExamSheetDropdown && (
                      <div className="dropdown-menu">
                        {examSheets.length === 0 ? (
                          <div className="dropdown-item">등록된 시험지가 없습니다</div>
                        ) : (
                          examSheets.map((sheet) => (
                            <div
                              key={sheet}
                              className="dropdown-item"
                              onClick={() => handleExamSheetSelect(sheet)}
                            >
                              {sheet}
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                )}
                <button
                  className="select-button"
                  style={{ marginLeft: 'auto' }}
                  onClick={() => setIsNewExamMode(true)}
                >
                  새로 만들기
                </button>
              </div>
              {isNewExamMode ? (
                <div className="create-problem-area">
                  <h2>새로 만들기</h2>
                  <div className="new-exam-school-select">
                    <span className="new-exam-school-label">학교</span>
                    <div className="dropdown-container">
                      <button
                        className="select-button"
                        onClick={() => {
                          setShowSchoolSidoDropdown(!showSchoolSidoDropdown)
                          setShowSchoolSigunguDropdown(false)
                          setShowSchoolNameDropdown(false)
                          closeNewExamPeriodMenus()
                          setShowTextbookDropdown(false)
                          setShowTextbookCategoryDropdown(false)
                          setShowMockGradeDropdown(false)
                          setShowMockExamDropdown(false)
                          setShowSupplementaryDropdown(false)
    closeTargetScopeMenus()
                        }}
                      >
                        {selectedSchoolSido || '시도'}
                      </button>
                      {showSchoolSidoDropdown && (
                        <div className="dropdown-menu">
                          {schoolSidoList.length === 0 ? (
                            <div className="dropdown-item">등록된 시도가 없습니다</div>
                          ) : (
                            schoolSidoList.map((sido) => (
                              <div
                                key={sido}
                                className="dropdown-item"
                                onClick={() => handleSchoolSidoSelect(sido)}
                              >
                                {sido}
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                    {selectedSchoolSido && (
                      <div className="dropdown-container">
                        <button
                          className="select-button"
                          onClick={() => {
                            setShowSchoolSigunguDropdown(!showSchoolSigunguDropdown)
                            setShowSchoolSidoDropdown(false)
                            setShowSchoolNameDropdown(false)
                            closeNewExamPeriodMenus()
                            setShowTextbookDropdown(false)
                          setShowTextbookCategoryDropdown(false)
                          setShowMockGradeDropdown(false)
                          setShowMockExamDropdown(false)
                            setShowSupplementaryDropdown(false)
    closeTargetScopeMenus()
                          }}
                        >
                          {selectedSchoolSigungu || '시군구'}
                        </button>
                        {showSchoolSigunguDropdown && (
                          <div className="dropdown-menu">
                            {isSchoolSigunguLoading ? (
                              <div className="dropdown-item">불러오는 중...</div>
                            ) : schoolSigunguList.length === 0 ? (
                              <div className="dropdown-item">등록된 시군구가 없습니다</div>
                            ) : (
                              schoolSigunguList.map((sigungu) => (
                                <div
                                  key={sigungu}
                                  className="dropdown-item"
                                  onClick={() => handleSchoolSigunguSelect(sigungu)}
                                >
                                  {sigungu}
                                </div>
                              ))
                            )}
                          </div>
                        )}
                      </div>
                    )}
                    {selectedSchoolSigungu && (
                      <div className="dropdown-container">
                        <button
                          className="select-button"
                          onClick={() => {
                            setShowSchoolNameDropdown(!showSchoolNameDropdown)
                            setShowSchoolSidoDropdown(false)
                            setShowSchoolSigunguDropdown(false)
                            closeNewExamPeriodMenus()
                            setShowTextbookDropdown(false)
                          setShowTextbookCategoryDropdown(false)
                          setShowMockGradeDropdown(false)
                          setShowMockExamDropdown(false)
                            setShowSupplementaryDropdown(false)
    closeTargetScopeMenus()
                          }}
                        >
                          {selectedSchoolName || '학교'}
                        </button>
                        {showSchoolNameDropdown && (
                          <div className="dropdown-menu new-exam-school-menu">
                            {isSchoolNameLoading ? (
                              <div className="dropdown-item">불러오는 중...</div>
                            ) : schoolNameList.length === 0 ? (
                              <div className="dropdown-item">등록된 학교가 없습니다</div>
                            ) : (
                              schoolNameList.map((schoolName) => (
                                <div
                                  key={schoolName}
                                  className="dropdown-item"
                                  onClick={() => handleSchoolNameSelect(schoolName)}
                                >
                                  {schoolName}
                                </div>
                              ))
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                  <div className={`new-exam-sheet-select${newExamPeriodMenuOpen ? ' is-open' : ''}`}>
                    <span className="new-exam-school-label">기출 시험지</span>
                    <div className="dropdown-container">
                      <button
                        type="button"
                        className="select-button"
                        onClick={() => openNewExamPeriodMenu('year')}
                      >
                        {newExamSheetYear ? formatExamSheetYearLabel(newExamSheetYear) : '연도'}
                      </button>
                      {showNewExamYearDropdown && (
                        <div className="dropdown-menu new-exam-period-menu">
                          {EXAM_SHEET_YEAR_OPTIONS.map((year) => (
                            <div
                              key={`new-year-${year}`}
                              className={`dropdown-item${newExamSheetYear === year ? ' is-selected' : ''}`}
                              onClick={() => {
                                setNewExamSheetYear(year)
                                closeNewExamPeriodMenus()
                              }}
                            >
                              {formatExamSheetYearLabel(year)}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="dropdown-container">
                      <button
                        type="button"
                        className="select-button"
                        onClick={() => openNewExamPeriodMenu('grade')}
                      >
                        {newExamSheetGrade || '학년'}
                      </button>
                      {showNewExamGradeDropdown && (
                        <div className="dropdown-menu new-exam-period-menu">
                          {EXAM_SHEET_GRADE_OPTIONS.map((grade) => (
                            <div
                              key={`new-grade-${grade}`}
                              className={`dropdown-item${newExamSheetGrade === grade ? ' is-selected' : ''}`}
                              onClick={() => {
                                setNewExamSheetGrade(grade)
                                closeNewExamPeriodMenus()
                              }}
                            >
                              {grade}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="dropdown-container">
                      <button
                        type="button"
                        className="select-button"
                        onClick={() => openNewExamPeriodMenu('semester')}
                      >
                        {newExamSheetSemester || '학기'}
                      </button>
                      {showNewExamSemesterDropdown && (
                        <div className="dropdown-menu new-exam-period-menu">
                          {EXAM_SHEET_SEMESTER_OPTIONS.map((semester) => (
                            <div
                              key={`new-semester-${semester}`}
                              className={`dropdown-item${newExamSheetSemester === semester ? ' is-selected' : ''}`}
                              onClick={() => {
                                setNewExamSheetSemester(semester)
                                closeNewExamPeriodMenus()
                              }}
                            >
                              {semester}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="dropdown-container">
                      <button
                        type="button"
                        className="select-button"
                        onClick={() => openNewExamPeriodMenu('examType')}
                      >
                        {newExamSheetExamType || '중간·기말'}
                      </button>
                      {showNewExamExamTypeDropdown && (
                        <div className="dropdown-menu new-exam-period-menu">
                          {EXAM_SHEET_EXAM_TYPE_OPTIONS.map((examType) => (
                            <div
                              key={`new-exam-type-${examType}`}
                              className={`dropdown-item${newExamSheetExamType === examType ? ' is-selected' : ''}`}
                              onClick={() => {
                                setNewExamSheetExamType(examType)
                                closeNewExamPeriodMenus()
                              }}
                            >
                              {examType}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className={`new-exam-sheet-select${targetExamPeriodMenuOpen ? ' is-open' : ''}`}>
                    <span className="new-exam-school-label">예상적중시험지</span>
                    <div className="dropdown-container">
                      <button
                        type="button"
                        className="select-button"
                        onClick={() => openTargetExamPeriodMenu('year')}
                      >
                        {targetExamSheetYear ? formatExamSheetYearLabel(targetExamSheetYear) : '연도'}
                      </button>
                      {showTargetExamYearDropdown && (
                        <div className="dropdown-menu new-exam-period-menu">
                          {EXAM_SHEET_YEAR_OPTIONS.map((year) => (
                            <div
                              key={`target-year-${year}`}
                              className={`dropdown-item${targetExamSheetYear === year ? ' is-selected' : ''}`}
                              onClick={() => {
                                setTargetExamSheetYear(year)
                                closeTargetExamPeriodMenus()
                              }}
                            >
                              {formatExamSheetYearLabel(year)}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="dropdown-container">
                      <button
                        type="button"
                        className="select-button"
                        onClick={() => openTargetExamPeriodMenu('grade')}
                      >
                        {targetExamSheetGrade || '학년'}
                      </button>
                      {showTargetExamGradeDropdown && (
                        <div className="dropdown-menu new-exam-period-menu">
                          {EXAM_SHEET_GRADE_OPTIONS.map((grade) => (
                            <div
                              key={`target-grade-${grade}`}
                              className={`dropdown-item${targetExamSheetGrade === grade ? ' is-selected' : ''}`}
                              onClick={() => {
                                setTargetExamSheetGrade(grade)
                                closeTargetExamPeriodMenus()
                              }}
                            >
                              {grade}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="dropdown-container">
                      <button
                        type="button"
                        className="select-button"
                        onClick={() => openTargetExamPeriodMenu('semester')}
                      >
                        {targetExamSheetSemester || '학기'}
                      </button>
                      {showTargetExamSemesterDropdown && (
                        <div className="dropdown-menu new-exam-period-menu">
                          {EXAM_SHEET_SEMESTER_OPTIONS.map((semester) => (
                            <div
                              key={`target-semester-${semester}`}
                              className={`dropdown-item${targetExamSheetSemester === semester ? ' is-selected' : ''}`}
                              onClick={() => {
                                setTargetExamSheetSemester(semester)
                                closeTargetExamPeriodMenus()
                              }}
                            >
                              {semester}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="dropdown-container">
                      <button
                        type="button"
                        className="select-button"
                        onClick={() => openTargetExamPeriodMenu('examType')}
                      >
                        {targetExamSheetExamType || '중간·기말'}
                      </button>
                      {showTargetExamExamTypeDropdown && (
                        <div className="dropdown-menu new-exam-period-menu">
                          {EXAM_SHEET_EXAM_TYPE_OPTIONS.map((examType) => (
                            <div
                              key={`target-exam-type-${examType}`}
                              className={`dropdown-item${targetExamSheetExamType === examType ? ' is-selected' : ''}`}
                              onClick={() => {
                                setTargetExamSheetExamType(examType)
                                closeTargetExamPeriodMenus()
                              }}
                            >
                              {examType}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className={`new-exam-book-select${showTextbookCategoryDropdown || showTextbookDropdown ? ' is-open' : ''}`}>
                    <span className="new-exam-school-label">기출시험지 교과서범위</span>
                    <div className="dropdown-container">
                      <button
                        type="button"
                        className="select-button"
                        onClick={() => {
                          setShowTextbookCategoryDropdown(!showTextbookCategoryDropdown)
                          setShowTextbookDropdown(false)
                          setShowMockGradeDropdown(false)
                          setShowMockExamDropdown(false)
                          setShowSchoolSidoDropdown(false)
                          setShowSchoolSigunguDropdown(false)
                          setShowSchoolNameDropdown(false)
                          closeNewExamPeriodMenus()
                          setShowSupplementaryDropdown(false)
    closeTargetScopeMenus()
                        }}
                      >
                        {selectedTextbookCategory || '분류'}
                      </button>
                      {showTextbookCategoryDropdown && (
                        <div className="dropdown-menu new-exam-period-menu">
                          {textbookCategoryList.length === 0 ? (
                            <div className="dropdown-item">등록된 분류가 없습니다</div>
                          ) : (
                            textbookCategoryList.map((category) => (
                              <div
                                key={category}
                                className={`dropdown-item${selectedTextbookCategory === category ? ' is-selected' : ''}`}
                                onClick={() => handleTextbookCategorySelect(category)}
                              >
                                {category}
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                    {selectedTextbookCategory && (
                      <div className="dropdown-container">
                        <button
                          type="button"
                          className="select-button new-exam-textbook-button"
                          onClick={() => {
                            setShowTextbookDropdown(!showTextbookDropdown)
                            setShowTextbookCategoryDropdown(false)
                          setShowMockGradeDropdown(false)
                          setShowMockExamDropdown(false)
                            setShowSchoolSidoDropdown(false)
                            setShowSchoolSigunguDropdown(false)
                            setShowSchoolNameDropdown(false)
                            closeNewExamPeriodMenus()
                            setShowSupplementaryDropdown(false)
    closeTargetScopeMenus()
                          }}
                        >
                          {isTextbookTitlesLoading ? '불러오는 중...' : (selectedTextbookTitle || '제목')}
                        </button>
                        {showTextbookDropdown && (
                          <div className="dropdown-menu new-exam-textbook-menu">
                            {isTextbookTitlesLoading ? (
                              <div className="dropdown-item">불러오는 중...</div>
                            ) : textbookTitleList.length === 0 ? (
                              <div className="dropdown-item">등록된 교과서가 없습니다</div>
                            ) : (
                              textbookTitleList.map((title) => (
                                <div
                                  key={title}
                                  className={`dropdown-item${selectedTextbookTitle === title ? ' is-selected' : ''}`}
                                  onClick={() => handleTextbookTitleSelect(title)}
                                >
                                  {title}
                                </div>
                              ))
                            )}
                          </div>
                        )}
                      </div>
                    )}
                    {selectedTextbookTitle && (
                      <div className="new-exam-unit-list new-exam-book-units">
                        {isTextbookUnitsLoading ? (
                          <p>단원을 불러오는 중...</p>
                        ) : textbookUnitList.length === 0 ? (
                          <p>등록된 단원이 없습니다</p>
                        ) : (
                          textbookUnitList.map((unit) => (
                            <label key={unit} className="checkbox-label">
                              <input
                                type="checkbox"
                                checked={selectedTextbookUnits.includes(unit)}
                                onChange={() => handleTextbookUnitToggle(unit)}
                              />
                              {unit}
                            </label>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                  <div className={`new-exam-book-select${showTargetTextbookCategoryDropdown || showTargetTextbookDropdown ? ' is-open' : ''}`}>
                    <span className="new-exam-school-label">예상적중시험지 교과서범위</span>
                    <div className="dropdown-container">
                      <button
                        type="button"
                        className="select-button"
                        onClick={() => {
                          setShowTargetTextbookCategoryDropdown(!showTargetTextbookCategoryDropdown)
                          setShowTargetTextbookDropdown(false)
                          setShowTargetMockGradeDropdown(false)
                          setShowTargetMockExamDropdown(false)
                          setShowTargetSupplementaryDropdown(false)
                          closeBaseScopeMenus()
                          setShowSchoolSidoDropdown(false)
                          setShowSchoolSigunguDropdown(false)
                          setShowSchoolNameDropdown(false)
                          closeNewExamPeriodMenus()
                        }}
                      >
                        {selectedTargetTextbookCategory || '분류'}
                      </button>
                      {showTargetTextbookCategoryDropdown && (
                        <div className="dropdown-menu new-exam-period-menu">
                          {textbookCategoryList.length === 0 ? (
                            <div className="dropdown-item">등록된 분류가 없습니다</div>
                          ) : (
                            textbookCategoryList.map((category) => (
                              <div
                                key={category}
                                className={`dropdown-item${selectedTargetTextbookCategory === category ? ' is-selected' : ''}`}
                                onClick={() => handleTargetTextbookCategorySelect(category)}
                              >
                                {category}
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                    {selectedTargetTextbookCategory && (
                      <div className="dropdown-container">
                        <button
                          type="button"
                          className="select-button new-exam-textbook-button"
                          onClick={() => {
                            setShowTargetTextbookDropdown(!showTargetTextbookDropdown)
                            setShowTargetTextbookCategoryDropdown(false)
                            setShowTargetMockGradeDropdown(false)
                            setShowTargetMockExamDropdown(false)
                            setShowTargetSupplementaryDropdown(false)
                            closeBaseScopeMenus()
                            setShowSchoolSidoDropdown(false)
                            setShowSchoolSigunguDropdown(false)
                            setShowSchoolNameDropdown(false)
                            closeNewExamPeriodMenus()
                          }}
                        >
                          {isTargetTextbookTitlesLoading ? '불러오는 중...' : (selectedTargetTextbookTitle || '제목')}
                        </button>
                        {showTargetTextbookDropdown && (
                          <div className="dropdown-menu new-exam-textbook-menu">
                            {isTargetTextbookTitlesLoading ? (
                              <div className="dropdown-item">불러오는 중...</div>
                            ) : targetTextbookTitleList.length === 0 ? (
                              <div className="dropdown-item">등록된 교과서가 없습니다</div>
                            ) : (
                              targetTextbookTitleList.map((title) => (
                                <div
                                  key={title}
                                  className={`dropdown-item${selectedTargetTextbookTitle === title ? ' is-selected' : ''}`}
                                  onClick={() => handleTargetTextbookTitleSelect(title)}
                                >
                                  {title}
                                </div>
                              ))
                            )}
                          </div>
                        )}
                      </div>
                    )}
                    {selectedTargetTextbookTitle && (
                      <div className="new-exam-unit-list new-exam-book-units">
                        {isTargetTextbookUnitsLoading ? (
                          <p>단원을 불러오는 중...</p>
                        ) : targetTextbookUnitList.length === 0 ? (
                          <p>등록된 단원이 없습니다</p>
                        ) : (
                          targetTextbookUnitList.map((unit) => (
                            <label key={unit} className="checkbox-label">
                              <input
                                type="checkbox"
                                checked={selectedTargetTextbookUnits.includes(unit)}
                                onChange={() => handleTargetTextbookUnitToggle(unit)}
                              />
                              {unit}
                            </label>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                  <div className={`new-exam-mock-select${showMockGradeDropdown || showMockExamDropdown ? ' is-open' : ''}`}>
                    <span className="new-exam-school-label">기출시험지 모의고사범위</span>
                    <div className="dropdown-container">
                      <button
                        type="button"
                        className="select-button"
                        onClick={() => {
                          setShowMockGradeDropdown(!showMockGradeDropdown)
                          setShowMockExamDropdown(false)
                          setShowTextbookCategoryDropdown(false)
                          setShowTextbookDropdown(false)
                          setShowSchoolSidoDropdown(false)
                          setShowSchoolSigunguDropdown(false)
                          setShowSchoolNameDropdown(false)
                          closeNewExamPeriodMenus()
                          setShowSupplementaryDropdown(false)
    closeTargetScopeMenus()
                        }}
                      >
                        {selectedMockExamGrade || '학년'}
                      </button>
                      {showMockGradeDropdown && (
                        <div className="dropdown-menu new-exam-period-menu">
                          {mockExamGradeList.length === 0 ? (
                            <div className="dropdown-item">등록된 학년이 없습니다</div>
                          ) : (
                            mockExamGradeList.map((grade) => (
                              <div
                                key={grade}
                                className={`dropdown-item${selectedMockExamGrade === grade ? ' is-selected' : ''}`}
                                onClick={() => handleMockExamGradeSelect(grade)}
                              >
                                {grade}
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                    {selectedMockExamGrade && (
                      <div className="new-exam-unit-list new-exam-book-units new-exam-mock-list">
                        {isMockExamNamesLoading ? (
                          <p>불러오는 중...</p>
                        ) : mockExamList.length === 0 ? (
                          <p>등록된 모의고사가 없습니다</p>
                        ) : (
                          mockExamList.map((name) => (
                            <label key={name} className="checkbox-label">
                              <input
                                type="checkbox"
                                checked={selectedMockExams.includes(name)}
                                onChange={() => handleMockExamToggle(name)}
                              />
                              {name}
                            </label>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                  <div className={`new-exam-mock-select${showTargetMockGradeDropdown || showTargetMockExamDropdown ? ' is-open' : ''}`}>
                    <span className="new-exam-school-label">예상적중시험지 모의고사범위</span>
                    <div className="dropdown-container">
                      <button
                        type="button"
                        className="select-button"
                        onClick={() => {
                          setShowTargetMockGradeDropdown(!showTargetMockGradeDropdown)
                          setShowTargetMockExamDropdown(false)
                          setShowTargetTextbookCategoryDropdown(false)
                          setShowTargetTextbookDropdown(false)
                          setShowTargetSupplementaryDropdown(false)
                          closeBaseScopeMenus()
                          setShowSchoolSidoDropdown(false)
                          setShowSchoolSigunguDropdown(false)
                          setShowSchoolNameDropdown(false)
                          closeNewExamPeriodMenus()
                        }}
                      >
                        {selectedTargetMockExamGrade || '학년'}
                      </button>
                      {showTargetMockGradeDropdown && (
                        <div className="dropdown-menu new-exam-period-menu">
                          {mockExamGradeList.length === 0 ? (
                            <div className="dropdown-item">등록된 학년이 없습니다</div>
                          ) : (
                            mockExamGradeList.map((grade) => (
                              <div
                                key={grade}
                                className={`dropdown-item${selectedTargetMockExamGrade === grade ? ' is-selected' : ''}`}
                                onClick={() => handleTargetMockExamGradeSelect(grade)}
                              >
                                {grade}
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                    {selectedTargetMockExamGrade && (
                      <div className="new-exam-unit-list new-exam-book-units new-exam-mock-list">
                        {isTargetMockExamNamesLoading ? (
                          <p>불러오는 중...</p>
                        ) : targetMockExamList.length === 0 ? (
                          <p>등록된 모의고사가 없습니다</p>
                        ) : (
                          targetMockExamList.map((name) => (
                            <label key={name} className="checkbox-label">
                              <input
                                type="checkbox"
                                checked={selectedTargetMockExams.includes(name)}
                                onChange={() => handleTargetMockExamToggle(name)}
                              />
                              {name}
                            </label>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                  <div className={`new-exam-supplementary-select${showSupplementaryDropdown ? ' is-open' : ''}`}>
                    <span className="new-exam-school-label">기출시험지 부교재범위</span>
                    <div className="dropdown-container">
                      <button
                        type="button"
                        className="select-button new-exam-textbook-button"
                        onClick={() => {
                          setShowSupplementaryDropdown(!showSupplementaryDropdown)
                          setShowTextbookDropdown(false)
                          setShowTextbookCategoryDropdown(false)
                          setShowMockGradeDropdown(false)
                          setShowMockExamDropdown(false)
                          setShowSchoolSidoDropdown(false)
                          setShowSchoolSigunguDropdown(false)
                          setShowSchoolNameDropdown(false)
                          closeNewExamPeriodMenus()
                        }}
                      >
                        {selectedSupplementaryBook || '책 이름'}
                      </button>
                      {showSupplementaryDropdown && (
                        <div className="dropdown-menu new-exam-textbook-menu">
                          {supplementaryBookList.length === 0 ? (
                            <div className="dropdown-item">등록된 부교재가 없습니다</div>
                          ) : (
                            supplementaryBookList.map((bookName) => (
                              <div
                                key={bookName}
                                className={`dropdown-item${selectedSupplementaryBook === bookName ? ' is-selected' : ''}`}
                                onClick={() => handleSupplementaryBookSelect(bookName)}
                              >
                                {bookName}
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                    {selectedSupplementaryBook && (
                      <div className="new-exam-unit-list new-exam-book-units new-exam-mock-list">
                        {isSupplementaryScopesLoading ? (
                          <p>하위범위를 불러오는 중...</p>
                        ) : supplementaryScopeList.length === 0 ? (
                          <p>등록된 하위범위가 없습니다</p>
                        ) : (
                          supplementaryScopeList.map((scope) => (
                            <label key={scope} className="checkbox-label">
                              <input
                                type="checkbox"
                                checked={selectedSupplementaryScopes.includes(scope)}
                                onChange={() => handleSupplementaryScopeToggle(scope)}
                              />
                              {scope}
                            </label>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                  <div className={`new-exam-supplementary-select${showTargetSupplementaryDropdown ? ' is-open' : ''}`}>
                    <span className="new-exam-school-label">예상적중시험지 부교재범위</span>
                    <div className="dropdown-container">
                      <button
                        type="button"
                        className="select-button new-exam-textbook-button"
                        onClick={() => {
                          setShowTargetSupplementaryDropdown(!showTargetSupplementaryDropdown)
                          setShowTargetTextbookDropdown(false)
                          setShowTargetTextbookCategoryDropdown(false)
                          setShowTargetMockGradeDropdown(false)
                          setShowTargetMockExamDropdown(false)
                          closeBaseScopeMenus()
                          setShowSchoolSidoDropdown(false)
                          setShowSchoolSigunguDropdown(false)
                          setShowSchoolNameDropdown(false)
                          closeNewExamPeriodMenus()
                        }}
                      >
                        {selectedTargetSupplementaryBook || '책 이름'}
                      </button>
                      {showTargetSupplementaryDropdown && (
                        <div className="dropdown-menu new-exam-textbook-menu">
                          {supplementaryBookList.length === 0 ? (
                            <div className="dropdown-item">등록된 부교재가 없습니다</div>
                          ) : (
                            supplementaryBookList.map((bookName) => (
                              <div
                                key={bookName}
                                className={`dropdown-item${selectedTargetSupplementaryBook === bookName ? ' is-selected' : ''}`}
                                onClick={() => handleTargetSupplementaryBookSelect(bookName)}
                              >
                                {bookName}
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                    {selectedTargetSupplementaryBook && (
                      <div className="new-exam-unit-list new-exam-book-units new-exam-mock-list">
                        {isTargetSupplementaryScopesLoading ? (
                          <p>하위범위를 불러오는 중...</p>
                        ) : targetSupplementaryScopeList.length === 0 ? (
                          <p>등록된 하위범위가 없습니다</p>
                        ) : (
                          targetSupplementaryScopeList.map((scope) => (
                            <label key={scope} className="checkbox-label">
                              <input
                                type="checkbox"
                                checked={selectedTargetSupplementaryScopes.includes(scope)}
                                onChange={() => handleTargetSupplementaryScopeToggle(scope)}
                              />
                              {scope}
                            </label>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                  <p>문제지를 사진으로 찍어 올리거나 PDF 파일을 올려주세요.</p>
                  <div className="new-exam-upload">
                    <div className="new-exam-upload-panel">
                      <h3>사진으로 올리기</h3>
                      <p>문제지를 사진으로 찍어 올립니다. 여러 장을 올릴 수 있습니다.</p>
                      <label className="select-button new-exam-upload-button">
                        사진 찍기 / 고르기
                        <input
                          type="file"
                          accept="image/*"
                          capture="environment"
                          multiple
                          hidden
                          onChange={(e) => {
                            const files = Array.from(e.target.files || [])
                            if (files.length > 0) {
                              setNewExamImageFiles((prev) => [...prev, ...files])
                            }
                            e.target.value = ''
                          }}
                        />
                      </label>
                      {newExamImageFiles.length > 0 && (
                        <ul className="new-exam-file-list">
                          {newExamImageFiles.map((file, index) => (
                            <li key={`${file.name}-${index}`}>
                              <span>{index + 1}. {file.name}</span>
                              <button
                                className="new-exam-file-remove"
                                onClick={() =>
                                  setNewExamImageFiles((prev) => prev.filter((_, i) => i !== index))
                                }
                              >
                                삭제
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                    <div className="new-exam-upload-panel">
                      <h3>PDF로 올리기</h3>
                      <p>문제지 PDF 파일을 올립니다.</p>
                      <label className="select-button new-exam-upload-button">
                        PDF 파일 고르기
                        <input
                          type="file"
                          accept="application/pdf,.pdf"
                          hidden
                          onChange={(e) => {
                            const file = e.target.files && e.target.files[0]
                            if (file) setNewExamPdfFile(file)
                            e.target.value = ''
                          }}
                        />
                      </label>
                      {newExamPdfFile && (
                        <ul className="new-exam-file-list">
                          <li>
                            <span>{newExamPdfFile.name}</span>
                            <button
                              className="new-exam-file-remove"
                              onClick={() => setNewExamPdfFile(null)}
                            >
                              삭제
                            </button>
                          </li>
                        </ul>
                      )}
                    </div>
                  </div>
                  <button
                    className="select-button primary"
                    onClick={handleAnalyzeNewExam}
                    disabled={
                      isAnalyzingNewExam
                      || isSavingExamModel
                      || (newExamAnalysis.length > 0)
                      || (newExamImageFiles.length === 0 && !newExamPdfFile)
                    }
                  >
                    {isAnalyzingNewExam
                      ? '분석 중... (1분 정도 걸릴 수 있습니다)'
                      : isSavingExamModel
                        ? '시험지모델 저장 중...'
                        : newExamAnalysis.length > 0
                          ? '분석완료'
                          : '분석하기'}
                  </button>
                  {newExamAnalysisError && <p className="exam-generate-error">{newExamAnalysisError}</p>}
                  {newExamTypeMessage && <p className="new-exam-model-message">{newExamTypeMessage}</p>}
                  {newExamAnalysis.length > 0 && (
                    <>
                    <ul className="new-exam-analysis-list">
                      {newExamAnalysis.map((item, index) => (
                        <li key={`${item.number}-${index}`} className="new-exam-analysis-item">
                          <div className="new-exam-analysis-main">
                            <span className="new-exam-question-label">{item.number}. {item.question_type}</span>
                            <textarea
                              className="new-exam-question-edit"
                              value={item.question ?? ''}
                              rows={2}
                              spellCheck={false}
                              aria-label={`${item.number}번 문제`}
                              placeholder="인식된 문제"
                              onChange={(e) => {
                                const next = e.target.value
                                fitExamQuestionField(e.target)
                                setNewExamAnalysis((prev) => prev.map((row, rowIndex) => (
                                  rowIndex === index ? { ...row, question: next } : row
                                )))
                              }}
                              ref={(element) => fitExamQuestionField(element)}
                            />
                          </div>
                          <p className="new-exam-source-line">{item.source_label || '기타 출처를 찾지 못함'}</p>
                        </li>
                      ))}
                    </ul>
                    <div className="new-exam-analysis-actions">
                      <button
                        type="button"
                        className="select-button"
                        onClick={handleDownloadAnalysisPdf}
                        disabled={isDownloadingAnalysis}
                      >
                        {isDownloadingAnalysis ? 'PDF 만드는 중...' : 'PDF로 받기'}
                      </button>
                    </div>
                    {analysisPdfError && <p className="exam-generate-error">{analysisPdfError}</p>}
                    {examModelError && <p className="exam-generate-error">{examModelError}</p>}
                    {examModelMessage && <p className="new-exam-model-message">{examModelMessage}</p>}
                    </>
                  )}
                </div>
              ) : (
              <div className="create-problem-area">
                {!selectedExamSheet && !isGeneratingExam && (
                  <>
                    <h2>문제 만들기</h2>
                    <p>학교와 시기별시험지를 선택하면 문항이 만들어집니다.</p>
                  </>
                )}
                {isGeneratingExam && <p>문제를 만들고 있습니다...</p>}
                {examGenerateError && <p className="exam-generate-error">{examGenerateError}</p>}
                {!isGeneratingExam && selectedExamSheet && generatedExamItems.length === 0 && !examGenerateError && (
                  <p>이 시험지에 문항 구성이 없습니다.</p>
                )}
                {!isGeneratingExam && generatedExamItems.length > 0 && (
                  <>
                    <div className="exam-generate-header">
                      <div className="exam-generate-actions">
                        <button
                          className="select-button"
                          onClick={handleReceiveExam}
                          disabled={isDownloadingExam}
                        >
                          {isDownloadingExam ? 'PDF 만드는 중...' : 'PDF로 받기'}
                        </button>
                        <button
                          className="select-button"
                          onClick={() => handleExamSheetSelect(selectedExamSheet)}
                          disabled={isDownloadingExam}
                        >
                          다시 만들기
                        </button>
                      </div>
                    </div>
                    {examPdfError && <p className="exam-generate-error exam-pdf-error">{examPdfError}</p>}
                    <article className="exam-sheet">
                      <header className="exam-sheet-head">
                        <p className="exam-sheet-school">학교 : {selectedExamSchool}</p>
                        <p className="exam-sheet-base">
                          기준이 되는 기출 시험지 : {generatedExamReferenceSheet || selectedExamSheet}
                        </p>
                        {generatedExamReferenceSheet && (
                          <>
                            <p className="exam-sheet-base">예상 적중 시험지 : {selectedExamSheet}</p>
                            {examTargetScopeRows(generatedExamTargetScopes).map((row) => (
                              <p key={row.key} className="exam-sheet-scope">
                                {row.label} : {row.text}
                              </p>
                            ))}
                          </>
                        )}
                      </header>
                      {generatedExamItems.map((item) => {
                        const questionParts = splitExamQuestion(item.question)
                        return (
                          <section key={item.orderNo} className="exam-sheet-item">
                            <p className="exam-sheet-meta">{examMetaLine(item)}</p>
                            <div className="exam-sheet-body">
                              <span className="exam-sheet-no">{examCompositionLabel(item.compositionNo)}</span>
                              <span className={item.question ? 'exam-sheet-text' : 'exam-sheet-text is-missing'}>
                                {examRichText(questionParts.first)}
                              </span>
                            </div>
                            {questionParts.rest && (
                              <p className="exam-sheet-rest">{examRichText(questionParts.rest)}</p>
                            )}
                          </section>
                        )
                      })}
                    </article>
                  </>
                )}
              </div>
              )}
            </>
          )}
        </div>
      )}

      {activeTab === 'admin' && isAdmin && (
        <div className="admin-container">
          {/* 관리자 서브 탭 */}
          <div className="admin-sub-tabs">
            <button
              className={`sub-tab-button ${adminSubTab === 'users' ? 'active' : ''}`}
              onClick={() => setAdminSubTab('users')}
            >
              사용자 관리
            </button>
            <button
              className={`sub-tab-button ${adminSubTab === 'books' ? 'active' : ''}`}
              onClick={() => setAdminSubTab('books')}
            >
              단어장 관리
            </button>
            <button
              className={`sub-tab-button ${adminSubTab === 'grammar' ? 'active' : ''}`}
              onClick={() => setAdminSubTab('grammar')}
            >
              문법 관리
            </button>
            <button
              className={`sub-tab-button ${adminSubTab === 'webbook' ? 'active' : ''}`}
              onClick={() => setAdminSubTab('webbook')}
            >
              webbook 관리
            </button>
            <button
              className={`sub-tab-button ${adminSubTab === 'blockwriting' ? 'active' : ''}`}
              onClick={() => setAdminSubTab('blockwriting')}
            >
              블럭영작 관리
            </button>
            <button
              className={`sub-tab-button ${adminSubTab === 'examQuestions' ? 'active' : ''}`}
              onClick={() => setAdminSubTab('examQuestions')}
            >
              문제만들기 관리
            </button>
            <button
              className={`sub-tab-button ${adminSubTab === 'examPapers' ? 'active' : ''}`}
              onClick={() => setAdminSubTab('examPapers')}
            >
              시험지 관리
            </button>
            <button
              className={`sub-tab-button ${adminSubTab === 'questionTypeSamples' ? 'active' : ''}`}
              onClick={() => setAdminSubTab('questionTypeSamples')}
            >
              시험지유형 관리
            </button>
            <button
              className={`sub-tab-button ${adminSubTab === 'questionBank' ? 'active' : ''}`}
              onClick={() => setAdminSubTab('questionBank')}
            >
              문제은행
            </button>
            <button
              className={`sub-tab-button ${adminSubTab === 'stats' ? 'active' : ''}`}
              onClick={() => setAdminSubTab('stats')}
            >
              통계 대시보드
            </button>
          </div>

          {adminSubTab === 'users' && (
            <div className="admin-users">
              {/* 새 사용자 추가 */}
              <div className="add-user-form">
                <h3>새 사용자 추가</h3>
                <div className="form-row">
                  <input
                    type="text"
                    className="user-input"
                    placeholder="사용자 이름"
                    value={newUserName}
                    onChange={(e) => setNewUserName(e.target.value)}
                    onKeyPress={(e) => e.key === 'Enter' && handleAddUser()}
                  />
                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={newUserIsAdmin}
                      onChange={(e) => setNewUserIsAdmin(e.target.checked)}
                    />
                    관리자 권한
                  </label>
                  <button className="add-button" onClick={handleAddUser}>
                    추가
                  </button>
                </div>
                {adminError && <div className="admin-error">{adminError}</div>}
              </div>

              {/* 사용자 목록 */}
              <div className="users-list">
                <h3>사용자 목록 ({adminUsers.length}명)</h3>
                {isLoadingAdmin ? (
                  <div className="loading">로딩 중...</div>
                ) : (
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>ID</th>
                        <th>이름</th>
                        <th>권한</th>
                        <th>가입일</th>
                        <th>작업</th>
                      </tr>
                    </thead>
                    <tbody>
                      {adminUsers.map(user => (
                        <tr key={user.id}>
                          <td>{user.id}</td>
                          <td>{user.username}</td>
                          <td>
                            <span className={`role-badge ${user.is_admin ? 'admin' : 'user'}`}>
                              {user.is_admin ? '관리자' : '사용자'}
                            </span>
                          </td>
                          <td>{formatDateOnly(user.created_at)}</td>
                          <td className="action-buttons">
                            {user.id !== userId && (
                              <>
                                <button 
                                  className="toggle-admin-btn"
                                  onClick={() => handleToggleAdmin(user.id)}
                                >
                                  {user.is_admin ? '권한 해제' : '관리자 지정'}
                                </button>
                                <button 
                                  className="delete-btn"
                                  onClick={() => handleDeleteUser(user.id, user.username)}
                                >
                                  삭제
                                </button>
                              </>
                            )}
                            {user.id === userId && (
                              <span className="current-user">(나)</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}

          {adminSubTab === 'books' && (
            <div className="admin-books">
              {/* 엑셀 파일 업로드 */}
              <div className="upload-section">
                <h3>엑셀 파일로 단어 추가</h3>
                <div className="upload-info">
                  <p>엑셀 파일 형식: 첫 번째 행에 컬럼명이 있어야 합니다.</p>
                  <p><strong>필수 컬럼:</strong> book_name, unit, english, korean</p>
                  <p><strong>선택 컬럼:</strong> example</p>
                </div>
                <div className="upload-form">
                  <input
                    id="excel-file-input"
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={(e) => setUploadFile(e.target.files[0])}
                    className="file-input"
                  />
                  <button 
                    className="upload-button"
                    onClick={handleFileUpload}
                    disabled={isUploading || !uploadFile}
                  >
                    {isUploading ? '업로드 중...' : '업로드'}
                  </button>
                </div>
                {uploadResult && (
                  <div className={`upload-result ${uploadResult.success ? 'success' : 'error'}`}>
                    {uploadResult.success ? (
                      <>
                        <p>{uploadResult.message}</p>
                        {uploadResult.skippedCount > 0 && (
                          <p>건너뛴 항목: {uploadResult.skippedCount}개</p>
                        )}
                        {uploadResult.errors && uploadResult.errors.length > 0 && (
                          <div className="upload-errors">
                            <p>오류 목록:</p>
                            <ul>
                              {uploadResult.errors.map((err, idx) => (
                                <li key={idx}>{err}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </>
                    ) : (
                      <>
                        <p>{uploadResult.error}</p>
                        {uploadResult.hint && <p className="hint">{uploadResult.hint}</p>}
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* 단어장 목록 */}
              <div className="books-list">
                <h3>단어장 목록 ({adminBooks.length}개)</h3>
                {adminBooks.length === 0 ? (
                  <div className="no-records">등록된 단어장이 없습니다</div>
                ) : (
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>단어장 이름</th>
                        <th>단원 수</th>
                        <th>단어 수</th>
                        <th>작업</th>
                      </tr>
                    </thead>
                    <tbody>
                      {adminBooks.map((book, index) => (
                        <tr key={index}>
                          <td>{book.book_name}</td>
                          <td>{book.unit_count}</td>
                          <td>{book.word_count}</td>
                          <td>
                            <button 
                              className="delete-btn"
                              onClick={() => handleDeleteBook(book.book_name)}
                            >
                              삭제
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}

          {adminSubTab === 'grammar' && (
            <div className="admin-grammar">
              {/* 엑셀 파일 업로드 */}
              <div className="upload-section">
                <h3>엑셀 파일로 문법 문제 추가</h3>
                <div className="upload-info">
                  <p>엑셀 파일 형식: 첫 번째 행에 컬럼명이 있어야 합니다.</p>
                  <p><strong>컬럼:</strong> 분류1, 분류2, 수준, 이미지파일, 분류 내 전체 문항 지시 사항, 단일 문항, 정답, 문장1, 문장2, 문장3, 해석1, 해석2, 해석3</p>
                </div>
                <div className="upload-form">
                  <input
                    id="grammar-excel-file-input"
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={(e) => setGrammarUploadFile(e.target.files[0])}
                    className="file-input"
                  />
                  <button 
                    className="upload-button"
                    onClick={handleGrammarFileUpload}
                    disabled={isGrammarUploading || !grammarUploadFile}
                  >
                    {isGrammarUploading ? '업로드 중...' : '업로드'}
                  </button>
                </div>
                {grammarUploadResult && (
                  <div className={`upload-result ${grammarUploadResult.success ? 'success' : 'error'}`}>
                    {grammarUploadResult.success ? (
                      <>
                        <p>{grammarUploadResult.message}</p>
                        {grammarUploadResult.skippedCount > 0 && (
                          <p>건너뛴 항목: {grammarUploadResult.skippedCount}개</p>
                        )}
                        {grammarUploadResult.errors && grammarUploadResult.errors.length > 0 && (
                          <div className="upload-errors">
                            <p>오류 목록:</p>
                            <ul>
                              {grammarUploadResult.errors.map((err, idx) => (
                                <li key={idx}>{err}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </>
                    ) : (
                      <>
                        <p>{grammarUploadResult.error}</p>
                        {grammarUploadResult.hint && <p className="hint">{grammarUploadResult.hint}</p>}
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* 문법 목록 */}
              <div className="grammar-list">
                <h3>문법 분류 목록 ({adminGrammar.length}개)</h3>
                {adminGrammar.length === 0 ? (
                  <div className="no-records">등록된 문법 문제가 없습니다</div>
                ) : (
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>분류1</th>
                        <th>분류2 수</th>
                        <th>문제 수</th>
                        <th>작업</th>
                      </tr>
                    </thead>
                    <tbody>
                      {adminGrammar.map((item, index) => (
                        <tr key={index}>
                          <td>{item.category1 || '(없음)'}</td>
                          <td>{item.category2_count}</td>
                          <td>{item.question_count}</td>
                          <td>
                            <button 
                              className="delete-btn"
                              onClick={() => handleDeleteGrammar(item.category1)}
                            >
                              삭제
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}

          {adminSubTab === 'blockwriting' && (
            <div className="admin-blockwriting">
              {/* 엑셀 파일 업로드 */}
              <div className="upload-section">
                <h3>엑셀 파일로 블럭영작 문제 추가</h3>
                <div className="upload-info">
                  <p>엑셀 파일 형식: book, lesson, sentence_number, english, korean_blocks, korean_full 컬럼 필요</p>
                </div>
                <div className="upload-controls">
                  <input
                    type="file"
                    accept=".xlsx,.xls"
                    onChange={(e) => setBlockwritingUploadFile(e.target.files[0])}
                    className="file-input"
                  />
                  <button
                    className="upload-button"
                    onClick={handleBlockwritingFileUpload}
                    disabled={!blockwritingUploadFile || isBlockwritingUploading}
                  >
                    {isBlockwritingUploading ? '업로드 중...' : '업로드'}
                  </button>
                  {adminBlockwriting.length > 0 && (
                    <button
                      className="delete-all-button"
                      onClick={handleDeleteAllBlockwriting}
                    >
                      전체 삭제
                    </button>
                  )}
                </div>
                {blockwritingUploadResult && (
                  <div className={`upload-result ${blockwritingUploadResult.success ? 'success' : 'error'}`}>
                    {blockwritingUploadResult.message || blockwritingUploadResult.error}
                  </div>
                )}
              </div>

              {/* 블럭영작 문제 목록 */}
              <div className="blockwriting-list">
                <h3>블럭영작 문제 목록 ({adminBlockwriting.length}개)</h3>
                {adminBlockwriting.length === 0 ? (
                  <div className="empty-message">등록된 블럭영작 문제가 없습니다.</div>
                ) : (
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>ID</th>
                        <th>교재</th>
                        <th>레슨</th>
                        <th>번호</th>
                        <th>영어</th>
                        <th>한글 블럭</th>
                        <th>한글 전체</th>
                        <th>관리</th>
                      </tr>
                    </thead>
                    <tbody>
                      {adminBlockwriting.map(item => (
                        <tr key={item.id}>
                          <td>{item.id}</td>
                          <td>{item.book}</td>
                          <td>{item.lesson}</td>
                          <td>{item.sentence_number}</td>
                          <td className="english-cell">{item.english}</td>
                          <td className="korean-blocks-cell">{item.korean_blocks}</td>
                          <td className="korean-full-cell">{item.korean_full}</td>
                          <td>
                            <button
                              className="delete-button"
                              onClick={() => handleDeleteBlockwriting(item.id)}
                            >
                              삭제
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}

          {adminSubTab === 'webbook' && (
            <div className="admin-books">
              <div className="upload-section">
                <h3>엑셀 파일로 webbook 문장 추가</h3>
                <div className="upload-info">
                  <p>엑셀 파일 형식: 첫 번째 행에 컬럼명이 있어야 합니다.</p>
                  <p><strong>필수 컬럼:</strong> book, section, unit, kor_sen, eng_sen</p>
                  <p>각 행에서 <strong>book</strong>, <strong>kor_sen</strong>, <strong>eng_sen</strong>은 반드시 값이 있어야 합니다. section, unit은 비워 둘 수 있습니다.</p>
                </div>
                <div className="upload-form">
                  <input
                    id="webbook-excel-file-input"
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={(e) => setWebbookUploadFile(e.target.files[0])}
                    className="file-input"
                  />
                  <button
                    className="upload-button"
                    onClick={handleWebbookFileUpload}
                    disabled={isWebbookUploading || !webbookUploadFile}
                  >
                    {isWebbookUploading ? '업로드 중...' : '업로드'}
                  </button>
                </div>
                {webbookUploadResult && (
                  <div className={`upload-result ${webbookUploadResult.success ? 'success' : 'error'}`}>
                    {webbookUploadResult.success ? (
                      <>
                        <p>{webbookUploadResult.message}</p>
                        {webbookUploadResult.skippedCount > 0 && (
                          <p>건너뛴 항목: {webbookUploadResult.skippedCount}개</p>
                        )}
                        {webbookUploadResult.errors && webbookUploadResult.errors.length > 0 && (
                          <div className="upload-errors">
                            <p>오류 목록:</p>
                            <ul>
                              {webbookUploadResult.errors.map((err, idx) => (
                                <li key={idx}>{err}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </>
                    ) : (
                      <>
                        <p>{webbookUploadResult.error}</p>
                        {webbookUploadResult.hint && <p className="hint">{webbookUploadResult.hint}</p>}
                      </>
                    )}
                  </div>
                )}
              </div>

              <div className="books-list">
                <h3>webbook 목록 ({adminWebbooks.length}개)</h3>
                {adminWebbooks.length === 0 ? (
                  <div className="no-records">등록된 webbook 데이터가 없습니다</div>
                ) : (
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>교재(book)</th>
                        <th>섹션 수</th>
                        <th>단원 수</th>
                        <th>문장 수</th>
                        <th>작업</th>
                      </tr>
                    </thead>
                    <tbody>
                      {adminWebbooks.map((item, index) => (
                        <tr key={index}>
                          <td>{item.book}</td>
                          <td>{item.section_count}</td>
                          <td>{item.unit_count}</td>
                          <td>{item.sentence_count}</td>
                          <td>
                            <button
                              className="delete-btn"
                              onClick={() => handleDeleteWebbook(item.book)}
                            >
                              삭제
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}

          {adminSubTab === 'examQuestions' && (
            <div className="admin-books">
              <div className="upload-section">
                <h3>엑셀 파일로 문제 추가</h3>
                <div className="upload-info">
                  <p>엑셀 파일 형식: 첫 번째 행에 컬럼명이 있어야 합니다.</p>
                  <p><strong>필수 컬럼:</strong> exam_scope(시험범위), question_type(문제유형), answer_format(객주), question(문제), answer(해답)</p>
                  <p><strong>객주</strong> 값은 <strong>객관식</strong> 또는 <strong>주관식</strong>만 가능합니다.</p>
                </div>
                <div className="upload-form">
                  <input
                    id="exam-question-excel-file-input"
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={(e) => setExamQuestionUploadFile(e.target.files[0])}
                    className="file-input"
                  />
                  <button
                    className="upload-button"
                    onClick={handleExamQuestionFileUpload}
                    disabled={isExamQuestionUploading || !examQuestionUploadFile}
                  >
                    {isExamQuestionUploading ? '업로드 중...' : '업로드'}
                  </button>
                </div>
                {examQuestionUploadResult && (
                  <div className={`upload-result ${examQuestionUploadResult.success ? 'success' : 'error'}`}>
                    {examQuestionUploadResult.success ? (
                      <>
                        <p>{examQuestionUploadResult.message}</p>
                        {examQuestionUploadResult.skippedCount > 0 && (
                          <p>건너뛴 항목: {examQuestionUploadResult.skippedCount}개</p>
                        )}
                        {examQuestionUploadResult.errors && examQuestionUploadResult.errors.length > 0 && (
                          <div className="upload-errors">
                            <p>오류 목록:</p>
                            <ul>
                              {examQuestionUploadResult.errors.map((err, idx) => (
                                <li key={idx}>{err}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </>
                    ) : (
                      <>
                        <p>{examQuestionUploadResult.error}</p>
                        {examQuestionUploadResult.hint && <p className="hint">{examQuestionUploadResult.hint}</p>}
                      </>
                    )}
                  </div>
                )}
              </div>

              <div className="books-list">
                <h3>문제 목록 ({adminExamQuestions.length}개 범위)</h3>
                {adminExamQuestions.length === 0 ? (
                  <div className="no-records">등록된 문제가 없습니다</div>
                ) : (
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>시험범위</th>
                        <th>유형 수</th>
                        <th>객관식</th>
                        <th>주관식</th>
                        <th>문제 수</th>
                        <th>작업</th>
                      </tr>
                    </thead>
                    <tbody>
                      {adminExamQuestions.map((item, index) => (
                        <tr key={index}>
                          <td>{item.exam_scope}</td>
                          <td>{item.type_count}</td>
                          <td>{item.multiple_choice_count}</td>
                          <td>{item.short_answer_count}</td>
                          <td>{item.question_count}</td>
                          <td>
                            <button
                              className="delete-btn"
                              onClick={() => handleDeleteExamQuestions(item.exam_scope)}
                            >
                              삭제
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}

          {adminSubTab === 'questionTypeSamples' && (
            <div className="admin-books">
              <div className="upload-section">
                <h3>엑셀 파일로 시험지유형 추가</h3>
                <div className="upload-info">
                  <p>엑셀 파일 형식: 첫 번째 행에 컬럼명이 있어야 합니다.</p>
                  <p><strong>필수 컬럼:</strong> 유형, 문제</p>
                  <p>시험지를 업로드하면 이 샘플들을 참고해 문항별 유형을 분석합니다.</p>
                </div>
                <div className="upload-form">
                  <input
                    id="question-type-sample-excel-file-input"
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={(e) => setQuestionTypeSampleUploadFile(e.target.files[0])}
                    className="file-input"
                  />
                  <button
                    className="upload-button"
                    onClick={handleQuestionTypeSampleFileUpload}
                    disabled={isQuestionTypeSampleUploading || !questionTypeSampleUploadFile}
                  >
                    {isQuestionTypeSampleUploading ? '업로드 중...' : '업로드'}
                  </button>
                </div>
                {questionTypeSampleUploadResult && (
                  <div className={`upload-result ${questionTypeSampleUploadResult.success ? 'success' : 'error'}`}>
                    {questionTypeSampleUploadResult.success ? (
                      <>
                        <p>{questionTypeSampleUploadResult.message}</p>
                        {questionTypeSampleUploadResult.skippedCount > 0 && (
                          <p>건너뛴 항목: {questionTypeSampleUploadResult.skippedCount}개</p>
                        )}
                        {questionTypeSampleUploadResult.errors && questionTypeSampleUploadResult.errors.length > 0 && (
                          <div className="upload-errors">
                            <p>오류 목록:</p>
                            <ul>
                              {questionTypeSampleUploadResult.errors.map((err, idx) => (
                                <li key={idx}>{err}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </>
                    ) : (
                      <>
                        <p>{questionTypeSampleUploadResult.error}</p>
                        {questionTypeSampleUploadResult.hint && <p className="hint">{questionTypeSampleUploadResult.hint}</p>}
                      </>
                    )}
                  </div>
                )}
              </div>

              <div className="books-list">
                <h3>시험지유형 목록 ({adminQuestionTypeSamples.length}개 유형)</h3>
                {adminQuestionTypeSamples.length === 0 ? (
                  <div className="no-records">등록된 시험지유형이 없습니다</div>
                ) : (
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>유형</th>
                        <th>샘플 수</th>
                        <th>작업</th>
                      </tr>
                    </thead>
                    <tbody>
                      {adminQuestionTypeSamples.map((item) => (
                        <tr key={item.question_type}>
                          <td>{item.question_type}</td>
                          <td>{item.sample_count}</td>
                          <td>
                            <button
                              className="delete-btn"
                              onClick={() => handleDeleteQuestionTypeSamples(item.question_type)}
                            >
                              삭제
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}

          {adminSubTab === 'examPapers' && (
            <div className="admin-books">
              <div className="upload-section">
                <h3>엑셀 파일로 시험지 반영</h3>
                <div className="upload-info">
                  <p>엑셀 파일 형식: 첫 번째 행에 컬럼명이 있어야 합니다.</p>
                  <p><strong>필수 컬럼:</strong> 학교, 시험별시험지, 순서번호, 구성번호, 출처들, 객주, 유형</p>
                  <p><strong>선택 컬럼:</strong> 출처구분, 문제, 시험지id, 사용자id</p>
                  <p><strong>객주</strong> 값은 <strong>객관식</strong> 또는 <strong>주관식</strong>만 가능합니다.</p>
                  <p><strong>출처구분</strong> 값은 <strong>교과서</strong>, <strong>모의고사</strong>, <strong>부교재</strong>, <strong>자작</strong>, <strong>외부지문</strong>, <strong>기타</strong>만 가능합니다. 비우면 구분하지 않습니다.</p>
                  <p><strong>문제</strong> 칸은 저장용입니다. 시기별 시험지를 고르면 출처·유형·객주에 맞는 문제를 문제 은행에서 불러옵니다.</p>
                  <p><strong>시험지id</strong>는 사용자가 만든 시험지를 구분하는 1 이상의 정수입니다. 같은 시험지의 문항은 같은 번호를 씁니다. 비우면 기출 시험지입니다.</p>
                  <p><strong>사용자id</strong>는 시험지를 만든 사용자의 번호입니다. 등록된 사용자만 넣을 수 있고, 비우면 기출 시험지입니다.</p>
                  <p>같은 학교, 시험별시험지, 순서번호, 시험지id가 이미 있으면 해당 행을 수정합니다.</p>
                </div>
                <div className="upload-form">
                  <input
                    id="exam-paper-excel-file-input"
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={(e) => setExamPaperUploadFile(e.target.files[0])}
                    className="file-input"
                  />
                  <button
                    className="upload-button"
                    onClick={handleExamPaperFileUpload}
                    disabled={isExamPaperUploading || !examPaperUploadFile}
                  >
                    {isExamPaperUploading ? '업로드 중...' : '업로드'}
                  </button>
                </div>
                {examPaperUploadResult && (
                  <div className={`upload-result ${examPaperUploadResult.success ? 'success' : 'error'}`}>
                    {examPaperUploadResult.success ? (
                      <>
                        <p>{examPaperUploadResult.message}</p>
                        {examPaperUploadResult.skippedCount > 0 && (
                          <p>건너뛴 항목: {examPaperUploadResult.skippedCount}개</p>
                        )}
                        {examPaperUploadResult.errors && examPaperUploadResult.errors.length > 0 && (
                          <div className="upload-errors">
                            <p>오류 목록:</p>
                            <ul>
                              {examPaperUploadResult.errors.map((err, idx) => (
                                <li key={idx}>{err}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </>
                    ) : (
                      <>
                        <p>{examPaperUploadResult.error}</p>
                        {examPaperUploadResult.hint && <p className="hint">{examPaperUploadResult.hint}</p>}
                      </>
                    )}
                  </div>
                )}
              </div>

              <div className="books-list">
                <h3>시험지 목록 ({adminExamPapers.length}개)</h3>
                {adminExamPapers.length === 0 ? (
                  <div className="no-records">등록된 시험지가 없습니다</div>
                ) : (
                  <div className="exam-paper-table-wrap">
                    <table className="admin-table">
                      <thead>
                        <tr>
                          <th>시험지id</th>
                          <th>사용자id</th>
                          <th>학교</th>
                          <th>시험별시험지</th>
                          <th>객관식</th>
                          <th>주관식</th>
                          <th>항목 수</th>
                          <th>작업</th>
                        </tr>
                      </thead>
                      <tbody>
                        {adminExamPapers.map((item) => (
                          <tr key={`${item.paper_id ?? 'base'}-${item.user_id ?? 'base'}-${item.school}-${item.exam_sheet}`}>
                            <td>{item.paper_id ?? ''}</td>
                            <td>{item.user_id ?? ''}</td>
                            <td>{item.school}</td>
                            <td>{item.exam_sheet}</td>
                            <td>{item.multiple_choice_count}</td>
                            <td>{item.short_answer_count}</td>
                            <td>{item.item_count}</td>
                            <td>
                              <button
                                className="delete-btn"
                                onClick={() => handleDeleteExamPaper(item.school, item.exam_sheet, item.paper_id)}
                              >
                                삭제
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="books-list">
                <h3>시험지 항목 ({adminExamPaperItems.length}개)</h3>
                {adminExamPaperItems.length === 0 ? (
                  <div className="no-records">등록된 항목이 없습니다</div>
                ) : (
                  <div className="exam-paper-table-wrap">
                    <table className="admin-table exam-paper-detail">
                      <thead>
                        <tr>
                          <th>시험지id</th>
                          <th>사용자id</th>
                          <th>학교</th>
                          <th>시험별시험지</th>
                          <th>기출시험지시기</th>
                          <th>순서번호</th>
                          <th>구성번호</th>
                          <th>출처구분</th>
                          <th>출처들</th>
                          <th>문제</th>
                          <th>객주</th>
                          <th>유형</th>
                        </tr>
                      </thead>
                      <tbody>
                        {adminExamPaperItems.map((item) => (
                          <tr key={item.id}>
                            <td>{item.paper_id ?? ''}</td>
                            <td>{item.user_id ?? ''}</td>
                            <td>{item.school}</td>
                            <td>{item.exam_sheet}</td>
                            <td>{item.reference_exam_sheet || ''}</td>
                            <td>{item.order_no}</td>
                            <td>{item.composition_no}</td>
                            <td>{item.source_type || ''}</td>
                            <td className="exam-paper-sources">{item.sources}</td>
                            <td className="exam-paper-question">{item.question || ''}</td>
                            <td>{item.answer_format}</td>
                            <td>{item.question_type}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {adminSubTab === 'questionBank' && (
            <div className="admin-books question-bank">
              <div className={`new-exam-book-select${showBankTextbookCategoryDropdown || showBankTextbookDropdown ? ' is-open' : ''}`}>
                <span className="new-exam-school-label">교과서</span>
                <div className="dropdown-container">
                  <button
                    type="button"
                    className="select-button"
                    onClick={() => {
                      setShowBankTextbookCategoryDropdown(!showBankTextbookCategoryDropdown)
                      setShowBankTextbookDropdown(false)
                      setShowBankMockGradeDropdown(false)
                      setShowBankSupplementaryDropdown(false)
                    }}
                  >
                    {selectedBankTextbookCategory || '분류'}
                  </button>
                  {showBankTextbookCategoryDropdown && (
                    <div className="dropdown-menu new-exam-period-menu">
                      {textbookCategoryList.length === 0 ? (
                        <div className="dropdown-item">등록된 분류가 없습니다</div>
                      ) : (
                        textbookCategoryList.map((category) => (
                          <div
                            key={category}
                            className={`dropdown-item${selectedBankTextbookCategory === category ? ' is-selected' : ''}`}
                            onClick={() => handleBankTextbookCategorySelect(category)}
                          >
                            {category}
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
                {selectedBankTextbookCategory && (
                  <div className="dropdown-container">
                    <button
                      type="button"
                      className="select-button new-exam-textbook-button"
                      onClick={() => {
                        setShowBankTextbookDropdown(!showBankTextbookDropdown)
                        setShowBankTextbookCategoryDropdown(false)
                        setShowBankMockGradeDropdown(false)
                        setShowBankSupplementaryDropdown(false)
                      }}
                    >
                      {isBankTextbookTitlesLoading ? '불러오는 중...' : (selectedBankTextbookTitle || '제목')}
                    </button>
                    {showBankTextbookDropdown && (
                      <div className="dropdown-menu new-exam-textbook-menu">
                        {isBankTextbookTitlesLoading ? (
                          <div className="dropdown-item">불러오는 중...</div>
                        ) : bankTextbookTitleList.length === 0 ? (
                          <div className="dropdown-item">등록된 교과서가 없습니다</div>
                        ) : (
                          bankTextbookTitleList.map((title) => (
                            <div
                              key={title}
                              className={`dropdown-item${selectedBankTextbookTitle === title ? ' is-selected' : ''}`}
                              onClick={() => handleBankTextbookTitleSelect(title)}
                            >
                              {title}
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                )}
                {selectedBankTextbookTitle && (
                  <div className="new-exam-unit-list new-exam-book-units">
                    {isBankTextbookUnitsLoading ? (
                      <p>단원을 불러오는 중...</p>
                    ) : bankTextbookUnitList.length === 0 ? (
                      <p>등록된 단원이 없습니다</p>
                    ) : (
                      bankTextbookUnitList.map((unit) => (
                        <label key={unit} className="checkbox-label">
                          <input
                            type="checkbox"
                            checked={selectedBankTextbookUnits.includes(unit)}
                            onChange={() => handleBankTextbookUnitToggle(unit)}
                          />
                          {unit}
                        </label>
                      ))
                    )}
                  </div>
                )}
              </div>
              <div className={`new-exam-mock-select${showBankMockGradeDropdown ? ' is-open' : ''}`}>
                <span className="new-exam-school-label">모의고사</span>
                <div className="dropdown-container">
                  <button
                    type="button"
                    className="select-button"
                    onClick={() => {
                      setShowBankMockGradeDropdown(!showBankMockGradeDropdown)
                      setShowBankTextbookCategoryDropdown(false)
                      setShowBankTextbookDropdown(false)
                      setShowBankSupplementaryDropdown(false)
                    }}
                  >
                    {selectedBankMockExamGrade || '학년'}
                  </button>
                  {showBankMockGradeDropdown && (
                    <div className="dropdown-menu new-exam-period-menu">
                      {mockExamGradeList.length === 0 ? (
                        <div className="dropdown-item">등록된 학년이 없습니다</div>
                      ) : (
                        mockExamGradeList.map((grade) => (
                          <div
                            key={grade}
                            className={`dropdown-item${selectedBankMockExamGrade === grade ? ' is-selected' : ''}`}
                            onClick={() => handleBankMockExamGradeSelect(grade)}
                          >
                            {grade}
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
                {selectedBankMockExamGrade && (
                  <div className="new-exam-unit-list new-exam-book-units new-exam-mock-list">
                    {isBankMockExamNamesLoading ? (
                      <p>불러오는 중...</p>
                    ) : bankMockExamList.length === 0 ? (
                      <p>등록된 모의고사가 없습니다</p>
                    ) : (
                      bankMockExamList.map((name) => (
                        <label key={name} className="checkbox-label">
                          <input
                            type="checkbox"
                            checked={selectedBankMockExams.includes(name)}
                            onChange={() => handleBankMockExamToggle(name)}
                          />
                          {name}
                        </label>
                      ))
                    )}
                  </div>
                )}
              </div>
              <div className={`new-exam-supplementary-select${showBankSupplementaryDropdown ? ' is-open' : ''}`}>
                <span className="new-exam-school-label">부교재</span>
                <div className="dropdown-container">
                  <button
                    type="button"
                    className="select-button new-exam-textbook-button"
                    onClick={() => {
                      setShowBankSupplementaryDropdown(!showBankSupplementaryDropdown)
                      setShowBankTextbookCategoryDropdown(false)
                      setShowBankTextbookDropdown(false)
                      setShowBankMockGradeDropdown(false)
                    }}
                  >
                    {selectedBankSupplementaryBook || '책 이름'}
                  </button>
                  {showBankSupplementaryDropdown && (
                    <div className="dropdown-menu new-exam-textbook-menu">
                      {supplementaryBookList.length === 0 ? (
                        <div className="dropdown-item">등록된 부교재가 없습니다</div>
                      ) : (
                        supplementaryBookList.map((bookName) => (
                          <div
                            key={bookName}
                            className={`dropdown-item${selectedBankSupplementaryBook === bookName ? ' is-selected' : ''}`}
                            onClick={() => handleBankSupplementaryBookSelect(bookName)}
                          >
                            {bookName}
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
                {selectedBankSupplementaryBook && (
                  <div className="new-exam-unit-list new-exam-book-units new-exam-mock-list">
                    {isBankSupplementaryScopesLoading ? (
                      <p>하위범위를 불러오는 중...</p>
                    ) : bankSupplementaryScopeList.length === 0 ? (
                      <p>등록된 하위범위가 없습니다</p>
                    ) : (
                      bankSupplementaryScopeList.map((scope) => (
                        <label key={scope} className="checkbox-label">
                          <input
                            type="checkbox"
                            checked={selectedBankSupplementaryScopes.includes(scope)}
                            onChange={() => handleBankSupplementaryScopeToggle(scope)}
                          />
                          {scope}
                        </label>
                      ))
                    )}
                  </div>
                )}
              </div>
              <div className="question-bank-upload">
                <label className={`upload-button${bankUploadFile ? ' is-disabled' : ''}`}>
                  파일업로드
                  <input
                    type="file"
                    hidden
                    disabled={Boolean(bankUploadFile)}
                    onChange={(e) => {
                      const file = e.target.files && e.target.files[0]
                      setBankUploadFile(file || null)
                      e.target.value = ''
                    }}
                  />
                </label>
                {bankUploadFile && (
                  <p className="question-bank-file-name">{bankUploadFile.name}</p>
                )}
                {bankUploadFile && (
                  <button
                    type="button"
                    className="upload-button"
                    onClick={handleMakeBankQuestions}
                    disabled={isMakingBankQuestions}
                  >
                    {isMakingBankQuestions ? '만드는 중...' : '유형별 문제 만들기'}
                  </button>
                )}
                {isMakingBankQuestions && (
                  <p className="question-bank-message">지문을 나누고 문제를 만들고 있습니다. 몇 분 걸릴 수 있습니다.</p>
                )}
                {bankQuestionError && <p className="question-bank-error">{bankQuestionError}</p>}
                {bankQuestionMessage && <p className="question-bank-message">{bankQuestionMessage}</p>}
              </div>
            </div>
          )}

          {adminSubTab === 'stats' && adminStats && (
            <div className="admin-stats">
              {/* 단어 맞추기 통계 카드 */}
              <h3 className="stats-section-title">단어 맞추기 통계</h3>
              <div className="stats-overview">
                <div className="stat-card">
                  <div className="stat-card-value">{adminStats.userCount}</div>
                  <div className="stat-card-label">전체 사용자</div>
                </div>
                <div className="stat-card">
                  <div className="stat-card-value">{adminStats.wordCount}</div>
                  <div className="stat-card-label">등록된 단어</div>
                </div>
                <div className="stat-card">
                  <div className="stat-card-value">{adminStats.totalProgress}</div>
                  <div className="stat-card-label">총 학습 기록</div>
                </div>
                <div className="stat-card">
                  <div className="stat-card-value">{adminStats.todayProgress}</div>
                  <div className="stat-card-label">오늘 학습</div>
                </div>
                <div className="stat-card">
                  <div className="stat-card-value">{adminStats.accuracy}%</div>
                  <div className="stat-card-label">전체 정답률</div>
                </div>
              </div>

              {/* 문법 익히기 통계 카드 */}
              <h3 className="stats-section-title">문법 익히기 통계</h3>
              <div className="stats-overview">
                <div className="stat-card">
                  <div className="stat-card-value">{adminStats.grammarCount || 0}</div>
                  <div className="stat-card-label">등록된 문법 문제</div>
                </div>
                <div className="stat-card">
                  <div className="stat-card-value">{adminStats.grammarTotalProgress || 0}</div>
                  <div className="stat-card-label">총 학습 기록</div>
                </div>
                <div className="stat-card">
                  <div className="stat-card-value">{adminStats.grammarTodayProgress || 0}</div>
                  <div className="stat-card-label">오늘 학습</div>
                </div>
                <div className="stat-card">
                  <div className="stat-card-value">{adminStats.grammarAccuracy || 0}%</div>
                  <div className="stat-card-label">전체 정답률</div>
                </div>
              </div>

              {/* 최근 7일 단어 학습량 */}
              <div className="weekly-stats">
                <h3>단어 맞추기 - 최근 7일 학습 현황</h3>
                {adminStats.weeklyStats && adminStats.weeklyStats.length > 0 ? (
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>날짜</th>
                        <th>학습 수</th>
                        <th>정답 수</th>
                        <th>정답률</th>
                      </tr>
                    </thead>
                    <tbody>
                      {adminStats.weeklyStats.map((stat, index) => (
                        <tr key={index}>
                          <td>{formatDateOnly(stat.date)}</td>
                          <td>{stat.count}</td>
                          <td>{stat.correct}</td>
                          <td>{Math.round((stat.correct / stat.count) * 100)}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <div className="no-records">최근 7일간 학습 기록이 없습니다</div>
                )}
              </div>

              {/* 사용자별 학습량 */}
              <div className="top-users">
                <h3>사용자별 학습량 (상위 10명)</h3>
                {adminStats.topUsers && adminStats.topUsers.length > 0 ? (
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>순위</th>
                        <th>사용자</th>
                        <th>총 학습</th>
                        <th>정답</th>
                        <th>정답률</th>
                      </tr>
                    </thead>
                    <tbody>
                      {adminStats.topUsers.map((user, index) => (
                        <tr key={index}>
                          <td>{index + 1}</td>
                          <td>{user.username}</td>
                          <td>{user.total_attempts}</td>
                          <td>{user.correct_count}</td>
                          <td>
                            {user.total_attempts > 0 
                              ? Math.round((user.correct_count / user.total_attempts) * 100) 
                              : 0}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <div className="no-records">학습 기록이 없습니다</div>
                )}
              </div>

              {/* 문법 익히기 최근 7일 학습량 */}
              <div className="weekly-stats">
                <h3>문법 익히기 - 최근 7일 학습 현황</h3>
                {adminStats.grammarWeeklyStats && adminStats.grammarWeeklyStats.length > 0 ? (
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>날짜</th>
                        <th>학습 수</th>
                        <th>정답 수</th>
                        <th>정답률</th>
                      </tr>
                    </thead>
                    <tbody>
                      {adminStats.grammarWeeklyStats.map((stat, index) => (
                        <tr key={index}>
                          <td>{formatDateOnly(stat.date)}</td>
                          <td>{stat.count}</td>
                          <td>{stat.correct}</td>
                          <td>{Math.round((stat.correct / stat.count) * 100)}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <div className="no-records">최근 7일간 문법 학습 기록이 없습니다</div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export default App
