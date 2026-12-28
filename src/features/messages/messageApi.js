export const MESSAGE_SELECT =
  '*, characters(name, color, text_color, avatar_letter, image_url)'

export const MESSAGE_PAGE_SIZE = 200

export const createClientMessageId = () => crypto.randomUUID()

export const fetchRoomMessages = async (supabase, roomId, { beforeSequence = null, pageSize = MESSAGE_PAGE_SIZE } = {}) => {
  let query = supabase
    .from('messages')
    .select(MESSAGE_SELECT)
    .eq('room_id', roomId)
    .order('sequence_no', { ascending: false })
    .limit(pageSize + 1)

  if (beforeSequence != null) query = query.lt('sequence_no', beforeSequence)

  const { data, error } = await query

  if (error) throw error
  const descending = data || []
  const page = descending.slice(0, pageSize)
  return {
    messages: [...page].reverse(),
    hasMore: descending.length > pageSize,
  }
}

export const fetchRoomReadCursors = async (supabase, roomId) => {
  const { data, error } = await supabase
    .from('room_read_cursors')
    .select('room_id, user_id, last_read_sequence, last_read_message_id, updated_at')
    .eq('room_id', roomId)

  if (error) throw error
  return data || []
}

export const hydrateMessageCharacter = async (supabase, message) => {
  if (!message?.character_id || message.characters) return message

  const { data, error } = await supabase
    .from('characters')
    .select('name, color, text_color, avatar_letter, image_url')
    .eq('id', message.character_id)
    .maybeSingle()

  if (error) throw error
  return { ...message, characters: data || null }
}

export const sendRoomMessage = async (supabase, message) => {
  const { data, error } = await supabase.rpc('send_room_message', {
    p_room_id: message.room_id,
    p_client_message_id: message.client_message_id,
    p_character_id: message.character_id || null,
    p_type: message.type,
    p_content: message.content,
    p_effect_key: message.effect_key || null,
  })

  if (error) throw error
  const persisted = Array.isArray(data) ? data[0] : data
  if (!persisted?.id) throw new Error('메시지 저장 결과가 비어 있습니다.')
  return persisted
}

export const updateMessageContent = async (supabase, messageId, content) => {
  const { data, error } = await supabase
    .from('messages')
    .update({ content })
    .eq('id', messageId)
    .select('id')
    .maybeSingle()

  if (error) throw error
  // 삭제됐거나 권한이 없으면 오류 없이 0건이 수정된다.
  if (!data) throw new Error('수정할 메시지를 찾지 못했습니다.')
}

export const advanceRoomReadCursor = async (supabase, roomId, messageId) => {
  const { data, error } = await supabase.rpc('advance_room_read_cursor', {
    p_room_id: roomId,
    p_message_id: messageId,
  })

  if (error) throw error
  return Array.isArray(data) ? data[0] : data
}

export const findRoomByInviteCode = async (supabase, inviteCode) => {
  const { data, error } = await supabase.rpc('find_room_by_invite_code', {
    p_invite_code: inviteCode.trim(),
  })
  if (error) throw error
  return Array.isArray(data) ? data[0] || null : data || null
}

export const joinRoomWithInvite = async (supabase, inviteCode, characterId, clientMessageId, roomGroupId = null) => {
  const { data, error } = await supabase.rpc('join_room_with_invite', {
    p_invite_code: inviteCode.trim(),
    p_character_id: characterId,
    p_client_message_id: clientMessageId,
    p_room_group_id: roomGroupId || null,
  })
  if (error) throw error
  return Array.isArray(data) ? data[0] || null : data || null
}
