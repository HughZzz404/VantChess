export async function request(path, options = {}) {
  const response = await fetch(path, { ...options, headers: { 'content-type': 'application/json', ...(options.headers ?? {}) } });
  const text = await response.text(); const body = text ? JSON.parse(text) : null;
  if (!response.ok) throw Object.assign(new Error(body?.error ?? 'request_failed'), { code: body?.error });
  return body;
}
export function messageFor(error, action) {
  const messages = { invalid_username: '用户名必须是 3–24 位英文字母、数字或下划线。', invalid_password: '密码需为 12–128 个字符。', invalid_invitation: '邀请资格无效、已使用或暂未开放。', rules_acceptance_required: '请先确认服务条款和公平对战规则。', username_taken: '该用户名已被使用，请选择其他用户名。', invalid_credentials: '用户名或密码不正确。', invalid_avatar: '请选择系统提供的预设头像。', invalid_visibility: '请选择公开或私密主页。', realtime_connection_required: '实时连接尚未建立，请稍候后重试。', game_not_found: '未找到这盘棋局或你无权查看。', not_your_turn: '现在轮到对手走棋。', stale_game_state: '棋盘已更新，请重新选择走法。', illegal_move: '该走法不合法。', promotion_required: '请明确选择升变棋子。', opening_move_already_made: '你已完成首着，不能使用普通取消路径。', opening_preparation_complete: '开局准备已经完成。', opening_exit_cooldown: '因近期多次开局退出或超时，当前无法进入匹配。', game_finished: '这盘棋已经结束。', game_not_formal: '正式棋局开始后才能执行此操作。', draw_offer_pending: '当前已有待处理的和棋提议。', draw_offer_missing: '没有可接受的和棋提议。', draw_claim_not_available: '当前局面尚不满足可申诉和棋条件。', formal_game_in_progress: '你已有一盘正式棋局进行中，将返回现有对局。' };
  return messages[error.code] ?? `${action}暂时无法完成，请稍后重试。`;
}
export async function currentSession() { return request('/api/session'); }
export function connectRealtime(onEvent, onOpen = () => {}) {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'; const socket = new WebSocket(`${protocol}//${location.host}/realtime`);
  socket.addEventListener('open', onOpen); socket.addEventListener('message', (message) => onEvent(JSON.parse(message.data))); return socket;
}
export function formatProfile(profile) { return `${profile.rating.label} · ${profile.rating.value} · ${profile.record.games} 盘`; }