import { fetchRoomMessages } from './messageApi'

const EXPORT_PAGE_SIZE = 500
const UNKNOWN_SPEAKER = '알 수 없음'

const parseJson = content => {
  try {
    return JSON.parse(content)
  } catch {
    return null
  }
}

const formatTime = value => new Date(value).toLocaleString('ko-KR')

// 중간에 실패하면 예외를 그대로 올려 일부만 저장되는 일을 막는다.
export const fetchAllRoomMessages = async (supabase, roomId) => {
  const pages = []
  let beforeSequence = null
  let hasMore = true
  while (hasMore) {
    const page = await fetchRoomMessages(supabase, roomId, { beforeSequence, pageSize: EXPORT_PAGE_SIZE })
    if (page.messages.length === 0) break
    pages.unshift(page.messages)
    beforeSequence = page.messages[0].sequence_no
    hasMore = page.hasMore
  }
  return pages.flat()
}

export const fetchRoomCommunicationLines = async (supabase, roomId) => {
  const linesBySession = {}
  for (let from = 0; ; from += EXPORT_PAGE_SIZE) {
    const { data, error } = await supabase
      .from('communication_session_messages')
      .select('id, session_id, content, created_at, characters(name), communication_sessions!inner(room_id)')
      .eq('communication_sessions.room_id', roomId)
      .order('created_at')
      .order('id')
      .range(from, from + EXPORT_PAGE_SIZE - 1)
    if (error) throw error
    for (const line of data || []) (linesBySession[line.session_id] ||= []).push(line)
    if ((data || []).length < EXPORT_PAGE_SIZE) return linesBySession
  }
}

const describeRandomResult = result => {
  if (result?.kind === 'dice') return `[주사위] ${(result.rolls || []).join(', ')} (합계 ${result.total})`
  if (result?.kind === 'chance') return `[성공·실패] ${result.success ? '성공' : '실패'}`
  if (result?.kind === 'character') return `[캐릭터 추첨] ${result.character?.name || UNKNOWN_SPEAKER}`
  if (result?.kind === 'king') {
    const assignments = (result.assignments || []).map(item => `${item.number}번 ${item.character?.name || UNKNOWN_SPEAKER}`)
    return [`[왕게임] 왕: ${result.king?.name || UNKNOWN_SPEAKER}`, assignments.join(', '), result.command && `명령: ${result.command}`]
      .filter(Boolean)
      .join('\n')
  }
  if (result?.kind === 'rps') {
    const plays = (result.plays || []).map(play => `${play.character?.name || UNKNOWN_SPEAKER} ${play.hand}`)
    const winners = (result.winners || []).map(character => character.name).join(', ')
    return `[가위바위보] ${plays.join(', ')} → ${winners ? `승자: ${winners}` : '무승부'}`
  }
  return '[랜덤 결과]'
}

const describeCommunication = (message, linesBySession) => {
  const record = parseJson(message.content)
  if (!record) return '[전화·문자]'
  const heading = [record.title, record.statusLabel, record.duration].filter(Boolean).join(' · ')
  const lines = (linesBySession[record.sessionId] || []).map(
    line => `  [${formatTime(line.created_at)}] ${line.characters?.name || UNKNOWN_SPEAKER}: ${line.content}`
  )
  return [`[전화·문자] ${heading}`, ...lines].join('\n')
}

const formatMessage = (message, linesBySession) => {
  const time = `[${formatTime(message.created_at)}]`
  const speaker = message.characters?.name || UNKNOWN_SPEAKER

  switch (message.type) {
    case 'narration':
      return `${time} 나레이션\n${message.content}`
    case 'chapter':
      return `${time} ──── ${message.content || '구분선'} ────`
    case 'member_joined':
    case 'member_left':
      return `${time} ${message.content}`
    case 'scene_transition': {
      const scene = parseJson(message.content)
      const heading = `${time} [장면 전환] ${scene?.name || '새로운 장소'}`
      return scene?.description ? `${heading}\n${scene.description}` : heading
    }
    case 'communication':
      return `${time} ${describeCommunication(message, linesBySession)}`
    case 'image':
      return `${time} ${speaker}\n[이미지] ${message.content}`
    case 'image_group': {
      const urls = parseJson(message.content)
      return `${time} ${speaker}\n${Array.isArray(urls) ? `[이미지 ${urls.length}장]\n${urls.join('\n')}` : '[이미지 묶음]'}`
    }
    case 'random_result':
      return `${time} ${speaker}\n${describeRandomResult(parseJson(message.content))}`
    case 'room_invite':
      // 초대 코드는 파일에 남기지 않는다.
      return `${time} ${speaker}\n[대화방 초대] ${parseJson(message.content)?.roomName || ''}`.trimEnd()
    default:
      return `${time} ${speaker}\n${message.content}`
  }
}

export const buildChatExportText = (roomName, messages, linesBySession = {}) =>
  [roomName || 'IDEA 채팅', ...messages.map(message => formatMessage(message, linesBySession))].join('\n\n')
