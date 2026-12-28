import { describe, expect, it, vi } from 'vitest'
import { buildChatExportText, fetchAllRoomMessages, fetchRoomCommunicationLines } from './chatExport'

const createHistoryClient = (total, failAt = null) => {
  let calls = 0
  const rows = Array.from({ length: total }, (_, index) => ({ id: `m-${index + 1}`, sequence_no: index + 1 }))
  const from = vi.fn(() => {
    let before = Infinity
    let limit = 0
    const query = {
      select: () => query,
      eq: () => query,
      order: () => query,
      limit: value => ((limit = value), query),
      lt: (_, value) => ((before = value), query),
      then: resolve => {
        calls += 1
        if (calls === failAt) return resolve({ data: null, error: new Error('offline') })
        return resolve({ data: rows.filter(row => row.sequence_no < before).reverse().slice(0, limit), error: null })
      },
    }
    return query
  })
  return { from }
}

const message = (type, content, extra = {}) => ({
  id: type,
  type,
  content: typeof content === 'string' ? content : JSON.stringify(content),
  created_at: '2026-12-28T00:00:00Z',
  characters: { name: '하루' },
  ...extra,
})

describe('fetchAllRoomMessages', () => {
  it('loads every page in timeline order without gaps or duplicates', async () => {
    const client = createHistoryClient(1203)
    const messages = await fetchAllRoomMessages(client, 'room-1')
    expect(messages.map(item => item.sequence_no)).toEqual(Array.from({ length: 1203 }, (_, index) => index + 1))
    expect(client.from).toHaveBeenCalledTimes(3)
  })

  it('returns an empty list for an empty room', async () => {
    await expect(fetchAllRoomMessages(createHistoryClient(0), 'room-1')).resolves.toEqual([])
  })

  it('fails instead of returning a partial history', async () => {
    await expect(fetchAllRoomMessages(createHistoryClient(1203, 2), 'room-1')).rejects.toThrow('offline')
  })
})

describe('fetchRoomCommunicationLines', () => {
  it('pages through the room lines and groups them by session', async () => {
    const rows = Array.from({ length: 501 }, (_, index) => ({ id: index, session_id: index < 500 ? 's-1' : 's-2' }))
    const query = {
      select: vi.fn(() => query),
      eq: vi.fn(() => query),
      order: vi.fn(() => query),
      range: vi.fn(async (start, end) => ({ data: rows.slice(start, end + 1), error: null })),
    }
    const lines = await fetchRoomCommunicationLines({ from: () => query }, 'room-1')
    expect(query.eq).toHaveBeenCalledWith('communication_sessions.room_id', 'room-1')
    expect(lines['s-1']).toHaveLength(500)
    expect(lines['s-2']).toHaveLength(1)
  })
})

describe('buildChatExportText', () => {
  it('writes readable text instead of raw JSON', () => {
    const character = name => ({ id: name, name })
    const text = buildChatExportText(
      '우리 방',
      [
        message('chat', '안녕'),
        message('narration', '비가 온다'),
        message('chapter', '1장', { characters: null }),
        message('member_joined', '하루님이 대화방에 들어왔어요.'),
        message('scene_transition', { locationId: 'l', name: '옥상', description: '바람이 분다' }),
        message('random_result', { kind: 'dice', rolls: [2, 5], total: 7 }),
        message('random_result', { kind: 'king', king: character('가'), assignments: [{ number: 1, character: character('나') }], command: '노래' }),
        message('random_result', { kind: 'rps', plays: [{ character: character('가'), hand: '바위' }, { character: character('나'), hand: '바위' }], winners: [] }),
        message('image_group', ['https://a/1.png', 'https://a/2.png']),
        message('communication', { sessionId: 's-1', title: '가 × 나', statusLabel: '통화 종료', duration: '01:05' }, { characters: null }),
      ],
      { 's-1': [{ content: '여보세요', created_at: '2026-12-28T00:00:00Z', characters: { name: '가' } }] }
    )

    for (const expected of [
      '우리 방', '하루\n안녕', '나레이션\n비가 온다', '──── 1장 ────', '하루님이 대화방에 들어왔어요.',
      '[장면 전환] 옥상\n바람이 분다', '[주사위] 2, 5 (합계 7)', '[왕게임] 왕: 가\n1번 나\n명령: 노래',
      '[가위바위보] 가 바위, 나 바위 → 무승부', '[이미지 2장]\nhttps://a/1.png\nhttps://a/2.png',
      '[전화·문자] 가 × 나 · 통화 종료 · 01:05', '가: 여보세요',
    ]) expect(text).toContain(expected)
    expect(text).not.toContain('{"')
  })

  it('never writes invite codes', () => {
    const text = buildChatExportText('방', [message('room_invite', { roomId: 'r', roomName: '다른 방', inviteCode: 'SECRET' })])
    expect(text).toContain('[대화방 초대] 다른 방')
    expect(text).not.toContain('SECRET')
  })

  it('survives broken special message content', () => {
    const types = ['scene_transition', 'random_result', 'image_group', 'communication', 'room_invite']
    expect(() => buildChatExportText('', types.map(type => message(type, '깨진 내용')))).not.toThrow()
  })
})
