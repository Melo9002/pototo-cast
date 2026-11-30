import { useState, type FormEvent } from 'react'
import { useI18n, type Lang } from './i18n'
import { Mascot } from './ui'
import { parseInvite } from './rooms'

interface Props {
  onCreate(): void
  onJoin(roomId: string): void
  onLang(lang: Lang): void
  maxRoom: number
}

export function LanguagePicker({ onLang }: { onLang(lang: Lang): void }) {
  const { lang, t } = useI18n()
  return <label className="lang-picker">
    <span className="sr-only">{t('language')}</span>
    <span aria-hidden="true">🌐</span>
    <select value={lang} onChange={(event) => onLang(event.target.value as Lang)}>
      <option value="en">English</option>
      <option value="pt-BR">Português (BR)</option>
    </select>
  </label>
}

export function Landing({ onCreate, onJoin, onLang, maxRoom }: Props) {
  const { t } = useI18n()
  const [invite, setInvite] = useState('')
  const [inviteError, setInviteError] = useState(false)

  const join = (event: FormEvent) => {
    event.preventDefault()
    const roomId = parseInvite(invite)
    if (!roomId) { setInviteError(true); return }
    onJoin(roomId)
  }

  return <div className="landing">
    <header className="topbar">
      <a className="logo" href="./" aria-label="PototoCast"><span className="logo-spud" aria-hidden="true">🥔</span><span className="logo-word">pototo<b>cast</b></span></a>
      <LanguagePicker onLang={onLang} />
    </header>

    <main className="hero">
      <section className="hero-copy">
        <p className="eyebrow"><span aria-hidden="true">✦</span> {t('eyebrow')}</p>
        <h1>{t('taglineA')}<br /><em>{t('taglineB')}</em></h1>
        <p className="lede">{t('lede')}</p>
        <div className="hero-actions">
          <button className="primary big" onClick={onCreate}>{t('createRoom')}</button>
          <form className="join-form" onSubmit={join} noValidate>
            <label htmlFor="invite">{t('joinLabel')}</label>
            <div className="join-row">
              <input id="invite" value={invite} placeholder={t('joinPlaceholder')} autoComplete="off" spellCheck={false}
                aria-invalid={inviteError} aria-describedby={inviteError ? 'invite-error' : undefined}
                onChange={(event) => { setInvite(event.target.value); setInviteError(false) }} />
              <button type="submit" disabled={!invite.trim()}>{t('join')}</button>
            </div>
            {inviteError && <p id="invite-error" className="field-error" role="alert">{t('joinInvalid')}</p>}
          </form>
        </div>
        <ul className="facts">
          <li>🔓 {t('factAccounts')}</li>
          <li>📦 {t('factDownloads')}</li>
          <li>🛋️ {t('factFriends', { max: maxRoom - 1 })}</li>
          <li>⚡ {t('factDirect')}</li>
        </ul>
      </section>

      <section className="hero-art" aria-hidden="true">
        <div className="tv">
          <div className="tv-top"><span className="dots"><i /><i /><i /></span><span>THE HANGOUT</span><span>✧</span></div>
          <div className="tv-screen">
            <Mascot className="hero-mascot" decorative />
            <p className="speech">{t('bubble')}</p>
          </div>
          <div className="tv-bottom"><span>♡ better together</span><span>pototo-powered ✦</span></div>
        </div>
      </section>
    </main>

    <section className="how" aria-labelledby="how-title">
      <h2 id="how-title">{t('howTitle')}</h2>
      <ol>
        <li><span className="how-icon" aria-hidden="true">🏠</span><b>{t('step1Title')}</b><p>{t('step1Body')}</p></li>
        <li><span className="how-icon" aria-hidden="true">💌</span><b>{t('step2Title')}</b><p>{t('step2Body')}</p></li>
        <li><span className="how-icon" aria-hidden="true">🎮</span><b>{t('step3Title')}</b><p>{t('step3Body')}</p></li>
      </ol>
      <p className="browser-note">{t('browserNote')}</p>
    </section>

    <footer className="footer"><span>{t('footerLove')} 🥔</span><span>{t('footerVoice')}</span></footer>
  </div>
}
