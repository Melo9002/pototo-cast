import { createContext, useContext } from 'react'

export type Lang = 'en' | 'pt-BR'

const en = {
  mascotAlt: 'Pototo, a smiling white-haired Lalafell in a blue cap',
  // Landing
  eyebrow: 'Your cozy corner of the internet',
  taglineA: 'Good games.',
  taglineB: 'Better company.',
  lede: 'Stream your game to friends right in the browser, and let them stream back. Keep talking on Discord; PototoCast handles the picture and the game sound.',
  createRoom: 'Create a room',
  joinLabel: 'Got an invite link?',
  joinPlaceholder: 'Paste the link or room code',
  join: 'Join',
  joinInvalid: 'That doesn’t look like a PototoCast link or room code.',
  factAccounts: 'No accounts',
  factDownloads: 'No downloads',
  factFriends: 'Up to {max} friends',
  factDirect: 'Video goes browser to browser',
  howTitle: 'How it works',
  step1Title: 'Make a room',
  step1Body: 'One click gives you a private invite link.',
  step2Title: 'Invite friends',
  step2Body: 'Paste the link in your Discord chat. They just click it.',
  step3Title: 'Share your game',
  step3Body: 'Pick Entire screen and turn on system audio for game sound.',
  bubble: 'Psst… bring snacks.',
  browserNote: 'Sharing works best in Chrome or Edge on a computer. Watching works almost anywhere.',
  footerLove: 'Made with potatoes & friendship',
  footerVoice: 'Keep Discord for voice · share the fun here',
  language: 'Language',

  // Room bar
  invite: 'Invite',
  inviteHint: 'Copy invite link',
  copied: 'Link copied! Paste it on Discord.',
  copyFallback: 'Copy this invite link:',
  roomCode: 'Room',
  lock: 'Lock room',
  unlock: 'Unlock room',
  locked: 'Locked',
  lockHint: 'Stop new people from joining, even with the link',
  hereCount: '{n} here',
  share: 'Share your screen',
  stop: 'Stop',
  stopSharing: 'Stop sharing',
  switchScreen: 'Switch screen',
  leave: 'Leave',
  settings: 'Settings',
  details: 'Connection details',
  close: 'Close',
  you: 'You',
  friend: 'Friend',

  // Connection
  serverConnecting: 'Connecting…',
  serverOnline: 'Connected',
  serverRetrying: 'Reconnecting in {s}s…',
  serverRetryingLong: 'Can’t reach the PototoCast server. It may be waking up; trying again in {s}s.',
  mediaConnecting: 'connecting…',
  mediaConnected: 'connected',
  mediaReconnecting: 'reconnecting…',
  mediaFailed: 'can’t connect',
  linkGood: 'Great',
  linkFair: 'Okay',
  linkPoor: 'Rough',
  linkUnknown: 'Measuring…',
  linkNone: 'Alone here',
  connectionLabel: 'Connection: {level}',

  // Live bar
  live: 'LIVE',
  notConnected: 'NOT CONNECTED',
  offlineExplain: 'Your screen is captured, but nobody can see it until PototoCast reconnects.',
  watchersNone: 'Nobody’s watching yet',
  watching: '{names} watching',
  connectingTo: '{names} connecting…',
  elsewhere: '{names} watching someone else',
  cantReach: 'Can’t reach {names}',
  popOut: 'Pop out live badge',
  popOutHint: 'A tiny always-on-top window, so you can see you’re live while playing',

  // Quality
  quality: 'Quality',
  resolution: 'Resolution',
  frameRate: 'Frame rate',
  uploadLimit: 'Upload limit',
  uploadLow: 'Low (5 Mbps)',
  uploadNormal: 'Normal (12 Mbps)',
  uploadHigh: 'High (25 Mbps)',
  uploadHelp: 'Your total upload across all viewers. Lower it if your internet struggles.',
  qualityHelp: 'Targets, not promises: the browser lowers quality when the network can’t keep up. Changes apply right away, even while live.',
  estimate: 'About {rate} upload with {n} viewer(s).',

  // Stage
  waitingTitle: 'Waiting for friends',
  waitingBody: 'Send the invite link on Discord. When someone shares, their game fills this space.',
  waitingTips: 'Grab a snack while you wait!|Stretch those gaming fingers.|Pototo is fluffing the cushions.|Best seat in the house, reserved for you.',
  nobodyTitle: 'Nobody’s sharing yet',
  nobodyBody: '{names} {verb} here. Share your screen, or wait for a friend to share.',
  isHere: 'is',
  areHere: 'are',
  selfPreview: 'Your stream: what friends see',
  loadingStream: 'Connecting to {name}’s screen…',
  pausedStream: '{name}’s screen is paused while you watch someone else.',
  clickForSound: 'Click for sound',
  noAudio: 'No sound in this stream',
  mute: 'Mute',
  unmute: 'Unmute',
  volume: 'Volume',
  fullscreen: 'Fullscreen (F)',
  exitFullscreen: 'Exit fullscreen (F)',
  measured: '{size} · {fps} fps',
  pickScreen: 'Whose screen to watch',

  // Events
  friendJoined: '{name} hopped in! 🥔',
  friendLeft: '{name} left. They can come back with the same link.',
  firstConnection: 'Connected to {name} ✨',
  captureEnded: 'Screen sharing stopped from the browser.',
  lockedByYou: 'You locked the room. New people can’t join, even with the link.',
  lockedBy: '{name} locked the room.',
  unlocked: 'Room unlocked. The invite link works again.',
  mediaFailedToast: 'Couldn’t connect directly to {name}. Trying again… (strict networks may need a TURN relay)',
  signalError: 'Something hiccuped while connecting. If a screen doesn’t show, leave and rejoin.',
  shareCancelled: 'Screen sharing was cancelled.',
  shareNotReadable: 'The browser couldn’t capture that screen. Try another screen or window.',
  shareNotFound: 'No screen was available to share.',
  shareUnsupported: 'This browser can’t share its screen. Try Chrome or Edge on a computer.',
  shareFailed: 'Couldn’t start screen sharing.',

  // Audio hints
  hintWindow: 'Window shares have no sound in browsers. For game audio, use Switch screen → Entire screen.',
  hintNoAudio: 'You’re sharing without sound. For game audio, use Switch screen, pick Entire screen and turn on Share system audio.',
  hintTab: 'You’re sharing a browser tab: only that tab’s sound is included.',
  hintEcho: 'Friends may hear their own Discord voices through your stream. Fix: in Discord, set Voice & Video → Output Device to a different device than your default one.',
  hintSoundOk: 'Game sound is on. 🎶',
  gotIt: 'Got it',

  // Room screens
  fullTitle: 'This couch is full!',
  fullBody: 'All {max} seats are taken. Ask a friend to free a spot, or start your own room.',
  lockedTitle: 'The door is locked 🔒',
  lockedBody: 'Someone in this room locked it. Ask them to unlock it, then try again.',
  invalidTitle: 'That invite link looks broken',
  invalidBody: 'Ask your friend to copy it again.',
  tryAgain: 'Try again',
  createOwn: 'Create my own room',
  backHome: 'Back home',

  // Settings
  yourName: 'Your name',
  showDetails: 'Show connection details',

  // Diagnostics
  diagIntro: 'Live numbers measured by your browser. “Not available” means the browser didn’t report it.',
  diagServer: 'PototoCast server',
  diagYourStream: 'Your stream',
  diagSelected: 'Selected quality',
  diagCapturing: 'Capturing',
  diagUploadMeasured: 'Total upload (measured)',
  diagUploadEstimate: 'Upload budget at this quality',
  diagFriend: 'Friend',
  diagConnection: 'Connection',
  diagPath: 'Route',
  diagDirect: 'Direct',
  diagRelayed: 'Relayed (TURN)',
  diagSending: 'Sending',
  diagReceiving: 'Receiving',
  diagPaused: 'Paused (not watching)',
  diagNotSending: 'Not sending',
  diagNotReceiving: 'Not receiving',
  diagRtt: 'Round trip',
  diagLoss: 'Packet loss',
  diagLimited: 'limited by {reason}',
  diagNA: 'Not available',
  diagNoFriends: 'Nobody else is here yet.',
  reason_bandwidth: 'bandwidth',
  reason_cpu: 'CPU',
  reason_other: 'other',
}

export type Key = keyof typeof en

const ptBR: Record<Key, string> = {
  mascotAlt: 'Pototo, Lalafell sorridente de cabelo branco e boné azul',
  eyebrow: 'Seu cantinho aconchegante na internet',
  taglineA: 'Bons jogos.',
  taglineB: 'Companhia melhor ainda.',
  lede: 'Transmita seu jogo pros amigos direto no navegador, e deixe eles transmitirem de volta. Continue conversando no Discord; o PototoCast cuida da imagem e do som do jogo.',
  createRoom: 'Criar uma sala',
  joinLabel: 'Recebeu um convite?',
  joinPlaceholder: 'Cole o link ou o código da sala',
  join: 'Entrar',
  joinInvalid: 'Isso não parece um link ou código do PototoCast.',
  factAccounts: 'Sem contas',
  factDownloads: 'Sem downloads',
  factFriends: 'Até {max} amigos',
  factDirect: 'Vídeo direto de navegador pra navegador',
  howTitle: 'Como funciona',
  step1Title: 'Crie uma sala',
  step1Body: 'Um clique e você ganha um link de convite privado.',
  step2Title: 'Chame os amigos',
  step2Body: 'Cole o link no chat do Discord. É só clicar.',
  step3Title: 'Compartilhe seu jogo',
  step3Body: 'Escolha Tela inteira e ative o áudio do sistema pro som do jogo.',
  bubble: 'Psiu… traz petiscos.',
  browserNote: 'Compartilhar funciona melhor no Chrome ou Edge no computador. Assistir funciona em quase qualquer lugar.',
  footerLove: 'Feito com batatas e amizade',
  footerVoice: 'Voz no Discord · diversão aqui',
  language: 'Idioma',

  invite: 'Convidar',
  inviteHint: 'Copiar link de convite',
  copied: 'Link copiado! Cole no Discord.',
  copyFallback: 'Copie este link de convite:',
  roomCode: 'Sala',
  lock: 'Trancar sala',
  unlock: 'Destrancar sala',
  locked: 'Trancada',
  lockHint: 'Impede que novas pessoas entrem, mesmo com o link',
  hereCount: '{n} aqui',
  share: 'Compartilhar tela',
  stop: 'Parar',
  stopSharing: 'Parar de compartilhar',
  switchScreen: 'Trocar tela',
  leave: 'Sair',
  settings: 'Configurações',
  details: 'Detalhes da conexão',
  close: 'Fechar',
  you: 'Você',
  friend: 'Batatinha',

  serverConnecting: 'Conectando…',
  serverOnline: 'Conectado',
  serverRetrying: 'Reconectando em {s}s…',
  serverRetryingLong: 'Não deu pra falar com o servidor do PototoCast. Ele pode estar acordando; tentando de novo em {s}s.',
  mediaConnecting: 'conectando…',
  mediaConnected: 'conectado',
  mediaReconnecting: 'reconectando…',
  mediaFailed: 'sem conexão',
  linkGood: 'Ótima',
  linkFair: 'Ok',
  linkPoor: 'Ruim',
  linkUnknown: 'Medindo…',
  linkNone: 'Sozinho aqui',
  connectionLabel: 'Conexão: {level}',

  live: 'AO VIVO',
  notConnected: 'SEM CONEXÃO',
  offlineExplain: 'Sua tela está sendo capturada, mas ninguém consegue ver até o PototoCast reconectar.',
  watchersNone: 'Ninguém assistindo ainda',
  watching: '{names} assistindo',
  connectingTo: '{names} conectando…',
  elsewhere: '{names} assistindo outra pessoa',
  cantReach: 'Sem conexão com {names}',
  popOut: 'Destacar selo ao vivo',
  popOutHint: 'Uma janelinha sempre por cima, pra você ver que está ao vivo enquanto joga',

  quality: 'Qualidade',
  resolution: 'Resolução',
  frameRate: 'Quadros por segundo',
  uploadLimit: 'Limite de upload',
  uploadLow: 'Baixo (5 Mbps)',
  uploadNormal: 'Normal (12 Mbps)',
  uploadHigh: 'Alto (25 Mbps)',
  uploadHelp: 'Seu upload total somando todos que assistem. Diminua se sua internet sofrer.',
  qualityHelp: 'São metas, não promessas: o navegador reduz a qualidade quando a rede não aguenta. As mudanças valem na hora, mesmo ao vivo.',
  estimate: 'Cerca de {rate} de upload com {n} pessoa(s) assistindo.',

  waitingTitle: 'Esperando os amigos',
  waitingBody: 'Mande o link de convite no Discord. Quando alguém compartilhar, o jogo aparece aqui.',
  waitingTips: 'Pega um lanchinho enquanto espera!|Alongue esses dedos gamers.|Pototo está arrumando as almofadas.|O melhor lugar da casa, reservado pra você.',
  nobodyTitle: 'Ninguém compartilhando ainda',
  nobodyBody: '{names} {verb} aqui. Compartilhe sua tela, ou espere alguém compartilhar.',
  isHere: 'está',
  areHere: 'estão',
  selfPreview: 'Sua transmissão: o que os amigos veem',
  loadingStream: 'Conectando à tela de {name}…',
  pausedStream: 'A tela de {name} está pausada enquanto você assiste outra pessoa.',
  clickForSound: 'Clique para ouvir',
  noAudio: 'Sem som nesta transmissão',
  mute: 'Silenciar',
  unmute: 'Ativar som',
  volume: 'Volume',
  fullscreen: 'Tela cheia (F)',
  exitFullscreen: 'Sair da tela cheia (F)',
  measured: '{size} · {fps} fps',
  pickScreen: 'Qual tela assistir',

  friendJoined: '{name} chegou! 🥔',
  friendLeft: '{name} saiu. Dá pra voltar com o mesmo link.',
  firstConnection: 'Conectado com {name} ✨',
  captureEnded: 'O compartilhamento foi encerrado pelo navegador.',
  lockedByYou: 'Você trancou a sala. Ninguém novo entra, mesmo com o link.',
  lockedBy: '{name} trancou a sala.',
  unlocked: 'Sala destrancada. O link de convite funciona de novo.',
  mediaFailedToast: 'Não deu pra conectar direto com {name}. Tentando de novo… (redes restritas podem precisar de TURN)',
  signalError: 'Algo engasgou na conexão. Se uma tela não aparecer, saia e entre de novo.',
  shareCancelled: 'Compartilhamento cancelado.',
  shareNotReadable: 'O navegador não conseguiu capturar essa tela. Tente outra tela ou janela.',
  shareNotFound: 'Nenhuma tela disponível para compartilhar.',
  shareUnsupported: 'Este navegador não compartilha a tela. Use o Chrome ou o Edge no computador.',
  shareFailed: 'Não deu pra começar a compartilhar.',

  hintWindow: 'Compartilhar uma janela não leva som nos navegadores. Para o áudio do jogo, use Trocar tela → Tela inteira.',
  hintNoAudio: 'Você está compartilhando sem som. Para o áudio do jogo, use Trocar tela, escolha Tela inteira e ative Compartilhar áudio do sistema.',
  hintTab: 'Você está compartilhando uma aba: só o som dessa aba vai junto.',
  hintEcho: 'Seus amigos podem ouvir a própria voz do Discord pela sua transmissão. Solução: no Discord, em Voz e vídeo → Dispositivo de saída, escolha um dispositivo diferente do padrão.',
  hintSoundOk: 'Som do jogo ligado. 🎶',
  gotIt: 'Entendi',

  fullTitle: 'O sofá está lotado!',
  fullBody: 'Todos os {max} lugares estão ocupados. Peça pra alguém liberar um espaço, ou crie sua própria sala.',
  lockedTitle: 'A porta está trancada 🔒',
  lockedBody: 'Alguém trancou esta sala. Peça pra destrancarem e tente de novo.',
  invalidTitle: 'Esse link de convite parece quebrado',
  invalidBody: 'Peça pra quem te convidou copiar de novo.',
  tryAgain: 'Tentar de novo',
  createOwn: 'Criar minha sala',
  backHome: 'Voltar ao início',

  yourName: 'Seu nome',
  showDetails: 'Mostrar detalhes da conexão',

  diagIntro: 'Números ao vivo medidos pelo seu navegador. “Indisponível” significa que o navegador não informou.',
  diagServer: 'Servidor do PototoCast',
  diagYourStream: 'Sua transmissão',
  diagSelected: 'Qualidade escolhida',
  diagCapturing: 'Capturando',
  diagUploadMeasured: 'Upload total (medido)',
  diagUploadEstimate: 'Orçamento de upload nesta qualidade',
  diagFriend: 'Pessoa',
  diagConnection: 'Conexão',
  diagPath: 'Rota',
  diagDirect: 'Direta',
  diagRelayed: 'Retransmitida (TURN)',
  diagSending: 'Enviando',
  diagReceiving: 'Recebendo',
  diagPaused: 'Pausado (não está assistindo)',
  diagNotSending: 'Sem envio',
  diagNotReceiving: 'Sem recebimento',
  diagRtt: 'Ida e volta',
  diagLoss: 'Perda de pacotes',
  diagLimited: 'limitado por {reason}',
  diagNA: 'Indisponível',
  diagNoFriends: 'Ninguém mais por aqui ainda.',
  reason_bandwidth: 'banda',
  reason_cpu: 'CPU',
  reason_other: 'outro motivo',
}

const dictionaries: Record<Lang, Record<Key, string>> = { en, 'pt-BR': ptBR }

export type Translate = (key: Key, vars?: Record<string, string | number>) => string

export function translator(lang: Lang): Translate {
  const dictionary = dictionaries[lang]
  return (key, vars) => {
    let text = dictionary[key] ?? en[key]
    if (vars) for (const [name, value] of Object.entries(vars)) text = text.replaceAll(`{${name}}`, String(value))
    return text
  }
}

const langKey = 'pototo-lang'

export function initialLang(): Lang {
  const saved = localStorage.getItem(langKey)
  if (saved === 'en' || saved === 'pt-BR') return saved
  return navigator.language?.toLowerCase().startsWith('pt') ? 'pt-BR' : 'en'
}

export function saveLang(lang: Lang) {
  try { localStorage.setItem(langKey, lang) } catch { /* ignore */ }
}

/** "Ana", "Ana & Leo", "Ana, Leo & Bia" (or "e" in Portuguese). */
export function listNames(names: string[], lang: Lang) {
  const and = lang === 'pt-BR' ? ' e ' : ' & '
  if (names.length <= 2) return names.join(and)
  return `${names.slice(0, -1).join(', ')}${and}${names.at(-1)}`
}

export const I18n = createContext<{ t: Translate; lang: Lang }>({ t: translator('en'), lang: 'en' })
export const useI18n = () => useContext(I18n)
