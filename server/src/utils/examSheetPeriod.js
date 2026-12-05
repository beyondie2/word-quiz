/** UI examSheetPeriod.js 와 동일 규칙 — exam_papers.exam_sheet 키 */

export const EXAM_SHEET_YEAR_OPTIONS = ['24', '25', '26', '27']

export const EXAM_SHEET_GRADE_OPTIONS = ['1학년', '2학년', '3학년']

export const EXAM_SHEET_SEMESTER_OPTIONS = ['1학기', '2학기']

export const EXAM_SHEET_EXAM_TYPE_OPTIONS = ['중간고사', '기말고사']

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

/** DB에 남아 있을 수 있는 예전 표기(학년도)를 표준 키로 바꾼다. 이미 표준이면 그대로 둔다. */
export function normalizeExamSheetKey(value) {
  const text = String(value ?? '').trim()
  if (!text) return ''
  const legacy = text.match(/^(\d{2})학년도(\d)학년(\d)학기(중간|기말)$/)
  if (legacy) {
    return `${legacy[1]}년${legacy[2]}학년${legacy[3]}학기${legacy[4]}`
  }
  return text
}

/** 조회 시 exam_sheet 컬럼에 남아 있을 수 있는 표기를 모두 포함한다. */
export function examSheetKeyAliases(value) {
  const standard = normalizeExamSheetKey(value)
  if (!standard) return []
  const aliases = new Set([standard, String(value ?? '').trim()])
  const parts = standard.match(/^(\d{2})년(\d)학년(\d)학기(중간|기말)$/)
  if (parts) {
    aliases.add(`${parts[1]}학년도${parts[2]}학년${parts[3]}학기${parts[4]}`)
  }
  return [...aliases].filter(Boolean)
}