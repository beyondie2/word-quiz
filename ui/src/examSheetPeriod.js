/** 시험지 exam_sheet 키: {연도}년{학년}{학기}{중간|기말} 예) 26년1학년2학기중간 */

export const EXAM_SHEET_YEAR_OPTIONS = ['24', '25', '26', '27']

export const EXAM_SHEET_GRADE_OPTIONS = ['1학년', '2학년', '3학년']

export const EXAM_SHEET_SEMESTER_OPTIONS = ['1학기', '2학기']

export const EXAM_SHEET_EXAM_TYPE_OPTIONS = ['중간고사', '기말고사']

export function formatExamSheetYearLabel(year) {
  const n = String(year ?? '').replace(/년$/, '').trim()
  return n ? `${n}년` : ''
}

export function examTypeToSheetSuffix(examType) {
  if (examType === '중간고사') return '중간'
  if (examType === '기말고사') return '기말'
  return ''
}

export function buildExamSheetKey({ year, grade, semester, examType }) {
  const yearPart = String(year ?? '').replace(/년$/, '').trim()
  const gradePart = String(grade ?? '').trim()
  const semesterPart = String(semester ?? '').trim()
  const suffix = examTypeToSheetSuffix(String(examType ?? '').trim())
  if (!yearPart || !gradePart || !semesterPart || !suffix) return ''
  return `${yearPart}년${gradePart}${semesterPart}${suffix}`
}