import { describe, expect, it } from 'vitest'
import { canAppendNarration, formatNewMessageCount, highestReadableMessage, mergeMessages, messageRenderKey } from './messageState'

describe('formatNewMessageCount', () => {
  it.each([
    [0, ''],
    [1, '1'],
    [99, '99'],
    [100, '99+'],
  ])('formats a count of %i as "%s"', (count, expected) => {
    expect(formatNewMessageCount(count)).toBe(expected)
  })
})

describe('mergeMessages', () => {
  it('replaces an optimistic message by client id without duplicating it', () => {
    const optimistic = {
      id: 'temp-1',
      client_message_id: 'client-1',
      content: 'hello',
      created_at: '2026-01-01T00:00:00Z',
      delivery_state: 'sending',
      characters: { name: 'A' },
    }
    const persisted = {
      id: 'server-1',
      client_message_id: 'client-1',
      content: 'hello',
      created_at: '2026-01-01T00:00:01Z',
      sequence_no: 7,
    }

    expect(mergeMessages([optimistic], persisted)).toEqual([
      expect.objectContaining({
        id: 'server-1',
        client_message_id: 'client-1',
        delivery_state: undefined,
        characters: { name: 'A' },
      }),
    ])
  })

  it('deduplicates the same realtime row received more than once', () => {
    const message = { id: 'server-1', sequence_no: 1, created_at: '2026-01-01T00:00:00Z' }
    expect(mergeMessages([message], message)).toHaveLength(1)
  })

  it('orders persisted messages by server sequence', () => {
    const result = mergeMessages(
      [{ id: 'later', sequence_no: 2, created_at: '2026-01-01T00:00:00Z' }],
      { id: 'earlier', sequence_no: 1, created_at: '2026-01-01T00:00:01Z' }
    )
    expect(result.map(message => message.id)).toEqual(['earlier', 'later'])
  })
})

describe('messageRenderKey', () => {
  it('stays stable when an optimistic message receives its server id', () => {
    const optimistic = { id: 'temp-1', client_message_id: 'client-1' }
    const persisted = { id: 'server-1', client_message_id: 'client-1' }

    expect(messageRenderKey(optimistic)).toBe(messageRenderKey(persisted))
  })

  it('falls back to the row id for legacy messages', () => {
    expect(messageRenderKey({ id: 'server-legacy' })).toBe('server-legacy')
  })
})

describe('highestReadableMessage', () => {
  it('advances through own and system messages while ignoring optimistic messages', () => {
    const result = highestReadableMessage(
      [
        { id: 'one', user_id: 'other', type: 'chat', sequence_no: 1 },
        { id: 'two', user_id: 'me', type: 'chat', sequence_no: 5 },
        { id: 'three', user_id: 'other', type: 'chapter', sequence_no: 6 },
        { id: 'temp-4', user_id: 'other', type: 'chat', sequence_no: 7 },
        { id: 'four', user_id: 'other', type: 'chat', sequence_no: 4 },
      ],
      'me'
    )
    expect(result.id).toBe('three')
  })
})

describe('canAppendNarration', () => {
  const saved = { id: 'message-1', type: 'narration', user_id: 'me', sequence_no: 3, effect_key: null }

  it('allows appending to my saved narration', () => {
    expect(canAppendNarration(saved, 'me', null)).toBe(true)
  })

  it.each([
    ['no message', undefined, null],
    ['an unsent message', { ...saved, id: 'temp-1', sequence_no: undefined }, null],
    ['another user', { ...saved, user_id: 'other' }, null],
    ['a chat message', { ...saved, type: 'chat' }, null],
    ['a message with an effect', { ...saved, effect_key: 'shout' }, null],
    ['a newly selected effect', saved, 'shout'],
  ])('rejects %s', (_label, message, effectKey) => {
    expect(canAppendNarration(message, 'me', effectKey)).toBe(false)
  })
})
