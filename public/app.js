const authView = document.querySelector('#auth-view');
const memberView = document.querySelector('#member-view');
const registerTab = document.querySelector('#register-tab');
const loginTab = document.querySelector('#login-tab');
const registerPanel = document.querySelector('#register-panel');
const loginPanel = document.querySelector('#login-panel');
const authMessage = document.querySelector('#auth-message');
const memberName = document.querySelector('#member-name');
const sessionStatus = document.querySelector('#session-status');
const realtimeStatus = document.querySelector('#realtime-status');
const eventStatus = document.querySelector('#event-status');
const echoButton = document.querySelector('#echo-button');
const logoutButton = document.querySelector('#logout-button');
const profileForm = document.querySelector('#profile-form');
const avatarOptions = document.querySelector('#avatar-options');
const profileAvatar = document.querySelector('#profile-avatar');
const profileUsername = document.querySelector('#profile-username');
const profileRating = document.querySelector('#profile-rating');
const profileRecord = document.querySelector('#profile-record');
const profileVisibilitySummary = document.querySelector('#profile-visibility-summary');
const profileMessage = document.querySelector('#profile-message');
const timeControlOptions = [...document.querySelectorAll('[data-time-control]')];
const matchmakingMessage = document.querySelector('#matchmaking-message');
const cancelMatchmaking = document.querySelector('#cancel-matchmaking');
const readyRoom = document.querySelector('#ready-room');
const readyRoomControl = document.querySelector('#ready-room-control');
const yourColor = document.querySelector('#your-color');
const opponentAvatar = document.querySelector('#opponent-avatar');
const opponentName = document.querySelector('#opponent-name');
const opponentRating = document.querySelector('#opponent-rating');
const liveBoard = document.querySelector('#live-board');
const flipBoard = document.querySelector('#flip-board');
const gameStatus = document.querySelector('#game-status');
const gameMessage = document.querySelector('#game-message');
const moveList = document.querySelector('#move-list');
const promotionPicker = document.querySelector('#promotion-picker');
let socket;
let availableAvatars = [];
let activeGame = null;
let boardOrientation = 'white';
let selectedSquare = null;
let legalTargetSquares = new Set();
let pendingPromotion = null;
const pieceSymbols = { wp: '♙', wn: '♘', wb: '♗', wr: '♖', wq: '♕', wk: '♔', bp: '♟', bn: '♞', bb: '♝', br: '♜', bq: '♛', bk: '♚' };

function showTab(tab) {
  const registering = tab === 'register'; registerTab.classList.toggle('is-active', registering); loginTab.classList.toggle('is-active', !registering);
  registerTab.setAttribute('aria-selected', String(registering)); loginTab.setAttribute('aria-selected', String(!registering)); registerPanel.hidden = !registering; loginPanel.hidden = registering; authMessage.textContent = '';
  (registering ? registerPanel : loginPanel).querySelector('input').focus();
}
async function request(path, options = {}) {
  const response = await fetch(path, { ...options, headers: { 'content-type': 'application/json', ...(options.headers ?? {}) } }); const body = response.status === 204 ? null : await response.json();
  if (!response.ok) throw Object.assign(new Error(body?.error ?? 'request_failed'), { code: body?.error }); return body;
}
function messageFor(error, action) {
  const messages = { invalid_username: '用户名必须是 3–24 位英文字母、数字或下划线。', invalid_password: '密码需为 12–128 个字符。', invalid_invitation: '邀请资格无效、已使用或暂未开放。', rules_acceptance_required: '请先确认服务条款和公平对战规则。', username_taken: '该用户名已被使用，请选择其他用户名。', invalid_credentials: '用户名或密码不正确。', invalid_avatar: '请选择系统提供的预设头像。', invalid_visibility: '请选择公开或私密主页。', invalid_time_control: '请选择 XCHESS 支持的时间控制。', realtime_connection_required: '实时连接尚未建立，请稍候后重试。', match_already_created: '已完成配对，不能再取消自动匹配。', not_your_turn: '现在轮到对手走棋。', stale_game_state: '棋盘已更新，请根据最新局面重新选择走法。', illegal_move: '该走法不合法。', promotion_required: '请明确选择升变棋子。', game_access_denied: '你无权操作这盘棋局。' };
  return messages[error.code] ?? `${action}暂时无法完成，请稍后重试。`;
}
function showGuest() { if (socket) socket.close(); socket = undefined; activeGame = null; authView.hidden = false; memberView.hidden = true; realtimeStatus.textContent = '需登录'; echoButton.disabled = true; renderMatchmaking({ state: 'idle' }); }
function renderProfile(profile) {
  profileAvatar.textContent = profile.avatar.symbol; profileUsername.textContent = profile.username; profileRating.textContent = `${profile.rating.label} · ${profile.rating.value}`; profileRecord.textContent = `${profile.record.games} 盘 · 胜 ${profile.record.wins} · 和 ${profile.record.draws} · 负 ${profile.record.losses}`;
  const isPublic = profile.visibility === 'public'; profileVisibilitySummary.textContent = isPublic ? '主页：公开' : '主页：私密'; profileVisibilitySummary.classList.toggle('is-private', !isPublic);
  avatarOptions.replaceChildren(...availableAvatars.map((avatar) => { const label = document.createElement('label'); label.className = 'avatar-choice'; const input = document.createElement('input'); input.type = 'radio'; input.name = 'avatarId'; input.value = avatar.id; input.checked = avatar.id === profile.avatar.id; const symbol = document.createElement('span'); symbol.className = 'avatar-symbol'; symbol.textContent = avatar.symbol; symbol.setAttribute('aria-hidden', 'true'); const name = document.createElement('span'); name.textContent = avatar.label; label.append(input, symbol, name); return label; }));
  profileForm.elements.visibility.value = profile.visibility;
}
function renderMatchmaking(matchmaking) {
  const matched = matchmaking.state === 'matched'; const queued = matchmaking.state === 'queued'; timeControlOptions.forEach((button) => { button.disabled = queued || matched; button.classList.toggle('is-selected', queued && button.dataset.timeControl === matchmaking.timeControl); }); cancelMatchmaking.hidden = !queued; readyRoom.hidden = !matched;
  if (matchmaking.state === 'idle') { activeGame = null; matchmakingMessage.textContent = '请选择一个时间控制进入匹配池。'; return; }
  if (queued) { matchmakingMessage.textContent = `正在 ${matchmaking.timeControlLabel} 匹配池中等待对手。你可以随时取消。`; return; }
  const room = matchmaking.readyRoom; matchmakingMessage.textContent = '匹配成功，服务端已创建权威棋局。'; readyRoomControl.textContent = `时间控制 · ${room.timeControlLabel}`; yourColor.textContent = room.yourColor === 'white' ? '你执白 · 白方先走' : '你执黑 · 等待白方先走'; yourColor.classList.toggle('is-black', room.yourColor === 'black'); opponentAvatar.textContent = room.opponent.avatar.symbol; opponentName.textContent = room.opponent.username; opponentRating.textContent = `${room.opponent.rating.label} · ${room.opponent.rating.value}`; void loadGame(room.gameId);
}
function ownPiece(square) { const piece = activeGame?.squares[square]; return piece?.[0] === (activeGame?.yourColor === 'white' ? 'w' : 'b'); }
function boardSquares() { const fileOrder = boardOrientation === 'white' ? 'abcdefgh' : 'hgfedcba'; const rankOrder = boardOrientation === 'white' ? '87654321' : '12345678'; return [...rankOrder].flatMap((rank) => [...fileOrder].map((file) => `${file}${rank}`)); }
function renderGame(game) {
  const isNewGame = !activeGame || activeGame.id !== game.id; activeGame = game; if (isNewGame) boardOrientation = game.yourColor;
  liveBoard.replaceChildren(...boardSquares().map((square) => { const button = document.createElement('button'); const [file, rank] = [square.charCodeAt(0) - 97, Number(square[1]) - 1]; const piece = game.squares[square]; button.type = 'button'; button.className = `board-square ${(file + rank) % 2 ? 'dark-square' : 'light-square'}${selectedSquare === square ? ' is-selected' : ''}${legalTargetSquares.has(square) ? ' is-legal-target' : ''}${game.lastMove && (game.lastMove.from === square || game.lastMove.to === square) ? ' is-last-move' : ''}`; button.dataset.square = square; button.setAttribute('role', 'gridcell'); button.setAttribute('aria-label', `${square}${piece ? ` ${pieceSymbols[piece]}` : ''}`); if (piece) { button.textContent = pieceSymbols[piece]; button.draggable = ownPiece(square); } return button; }));
  const yourTurn = game.turn === game.yourColor; gameStatus.textContent = game.check ? `${game.check === game.yourColor ? '你正在被将军' : '对手正在被将军'} · ${yourTurn ? '轮到你走棋' : '轮到对手走棋'}` : (yourTurn ? '轮到你走棋' : '轮到对手走棋'); gameStatus.classList.toggle('is-check', Boolean(game.check));
  moveList.replaceChildren(...game.moves.map((san, index) => { const item = document.createElement('li'); item.textContent = `${Math.floor(index / 2) + 1}${index % 2 === 0 ? '.' : '…'} ${san}`; return item; }));
}
function clearSelection() { selectedSquare = null; legalTargetSquares = new Set(); pendingPromotion = null; promotionPicker.hidden = true; if (activeGame) renderGame(activeGame); }
function requestLegalMoves(square) { if (!activeGame || !ownPiece(square)) return; socket?.send(JSON.stringify({ type: 'game.legalMoves', gameId: activeGame.id, from: square })); }
function requiresPromotion(from, to) { return activeGame?.squares[from] === `${activeGame.yourColor === 'white' ? 'w' : 'b'}p` && (to[1] === '1' || to[1] === '8'); }
function submitMove(from, to, promotion) { if (!activeGame) return; socket?.send(JSON.stringify({ type: 'game.move', gameId: activeGame.id, from, to, promotion, version: activeGame.version })); clearSelection(); }
function chooseSquare(square) {
  if (!activeGame) return;
  if (!selectedSquare) { requestLegalMoves(square); return; }
  if (legalTargetSquares.has(square)) { if (requiresPromotion(selectedSquare, square)) { pendingPromotion = { from: selectedSquare, to: square }; promotionPicker.hidden = false; return; } submitMove(selectedSquare, square); return; }
  clearSelection(); if (ownPiece(square)) requestLegalMoves(square);
}
async function loadProfile() { const response = await request('/api/profile'); availableAvatars = response.availableAvatars; renderProfile(response.profile); }
async function loadMatchmaking() { const response = await request('/api/matchmaking'); renderMatchmaking(response.matchmaking); }
async function loadGame(gameId) { if (!gameId) return; try { const response = await request(`/api/games/${encodeURIComponent(gameId)}`); renderGame(response.game); } catch { gameMessage.textContent = '棋局状态暂时无法加载。'; } }
function connectRealtime() {
  if (socket) socket.close(); const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'; socket = new WebSocket(`${protocol}//${location.host}/realtime`);
  socket.addEventListener('open', () => { realtimeStatus.textContent = '已连接'; echoButton.disabled = false; void loadMatchmaking(); });
  socket.addEventListener('message', (message) => {
    const event = JSON.parse(message.data); if (event.type === 'connection.ready') eventStatus.textContent = `实时身份已验证：${event.user.username}`; if (event.type === 'echo.received') eventStatus.textContent = `服务端已回传测试事件：${JSON.stringify(event.payload)}`;
    if (event.type === 'matchmaking.queued' || event.type === 'matchmaking.cancelled' || event.type === 'match.ready') renderMatchmaking(event);
    if (event.type === 'game.state') { gameMessage.textContent = '服务端已同步棋盘状态。'; renderGame(event.game); }
    if (event.type === 'game.legal-moves' && activeGame && event.gameId === activeGame.id) { selectedSquare = event.from; legalTargetSquares = new Set(event.targets); renderGame(activeGame); }
    if (event.type === 'game.rejected') { gameMessage.textContent = messageFor({ code: event.code }, '走棋'); void loadGame(event.gameId); }
    if (event.type === 'error') eventStatus.textContent = `实时连接错误：${event.code}`;
  }); socket.addEventListener('close', () => { realtimeStatus.textContent = '连接已关闭'; echoButton.disabled = true; });
}
function showMember(user) { authView.hidden = true; memberView.hidden = false; memberName.textContent = user.username; sessionStatus.textContent = `已验证 · ${new Date(user.rulesAcceptedAt).toLocaleDateString('zh-CN')}`; eventStatus.textContent = '正在建立服务端实时连接。'; void loadProfile().catch(() => { profileMessage.textContent = '个人主页暂时无法加载。'; }); renderMatchmaking({ state: 'idle' }); connectRealtime(); }
registerTab.addEventListener('click', () => showTab('register')); loginTab.addEventListener('click', () => showTab('login'));
registerPanel.addEventListener('submit', async (event) => { event.preventDefault(); authMessage.textContent = ''; const data = new FormData(registerPanel); try { const response = await request('/api/auth/register', { method: 'POST', body: JSON.stringify({ invitationCode: data.get('invitationCode'), username: data.get('username'), password: data.get('password'), acceptTerms: data.get('acceptTerms') === 'on', acceptFairPlay: data.get('acceptFairPlay') === 'on' }) }); registerPanel.reset(); showMember(response.user); } catch (error) { authMessage.textContent = messageFor(error, '注册'); } });
loginPanel.addEventListener('submit', async (event) => { event.preventDefault(); authMessage.textContent = ''; const data = new FormData(loginPanel); try { const response = await request('/api/auth/login', { method: 'POST', body: JSON.stringify({ username: data.get('username'), password: data.get('password') }) }); loginPanel.reset(); showMember(response.user); } catch (error) { authMessage.textContent = messageFor(error, '登录'); } });
profileForm.addEventListener('submit', async (event) => { event.preventDefault(); profileMessage.textContent = ''; const data = new FormData(profileForm); try { const response = await request('/api/profile', { method: 'PUT', body: JSON.stringify({ avatarId: data.get('avatarId'), visibility: data.get('visibility') }) }); availableAvatars = response.availableAvatars; renderProfile(response.profile); profileMessage.textContent = '个人主页设置已保存。'; } catch (error) { profileMessage.textContent = messageFor(error, '保存'); } });
timeControlOptions.forEach((button) => button.addEventListener('click', async () => { matchmakingMessage.textContent = ''; try { const response = await request('/api/matchmaking/queue', { method: 'POST', body: JSON.stringify({ timeControl: button.dataset.timeControl }) }); renderMatchmaking(response.matchmaking); } catch (error) { matchmakingMessage.textContent = messageFor(error, '进入匹配池'); } }));
cancelMatchmaking.addEventListener('click', async () => { try { const response = await request('/api/matchmaking/queue', { method: 'DELETE', body: '{}' }); renderMatchmaking(response.matchmaking); } catch (error) { matchmakingMessage.textContent = messageFor(error, '取消匹配'); } });
liveBoard.addEventListener('click', (event) => { const square = event.target.closest('[data-square]')?.dataset.square; if (square) chooseSquare(square); });
liveBoard.addEventListener('dragstart', (event) => { const square = event.target.closest('[data-square]')?.dataset.square; if (square && ownPiece(square)) event.dataTransfer.setData('text/plain', square); else event.preventDefault(); });
liveBoard.addEventListener('dragover', (event) => event.preventDefault()); liveBoard.addEventListener('drop', (event) => { event.preventDefault(); const from = event.dataTransfer.getData('text/plain'); const to = event.target.closest('[data-square]')?.dataset.square; if (!from || !to) return; if (requiresPromotion(from, to)) { pendingPromotion = { from, to }; promotionPicker.hidden = false; return; } submitMove(from, to); });
flipBoard.addEventListener('click', () => { boardOrientation = boardOrientation === 'white' ? 'black' : 'white'; if (activeGame) renderGame(activeGame); });
promotionPicker.addEventListener('click', (event) => { const promotion = event.target.dataset.promotion; if (promotion && pendingPromotion) submitMove(pendingPromotion.from, pendingPromotion.to, promotion); });
echoButton.addEventListener('click', () => socket?.send(JSON.stringify({ type: 'echo', payload: { source: 'authenticated-ui', sentAt: new Date().toISOString() } })));
logoutButton.addEventListener('click', async () => { await request('/api/auth/logout', { method: 'POST', body: '{}' }); showGuest(); });
try { const session = await request('/api/session'); showMember(session.user); } catch { showGuest(); }