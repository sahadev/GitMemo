import { useState } from 'react'
import { Menu, Moon, Sun, X } from 'lucide-react'
import Brand from '../components/Brand'
import { useI18n } from '../i18n/useI18n'
import { useTheme } from '../useTheme'

export default function TopNav() {
  const { t, lang, setLang } = useI18n()
  const { toggleTheme } = useTheme()
  const [menuOpen, setMenuOpen] = useState(false)

  const links = [
    { href: '#whats-new', label: t('nav.whatsNew') },
    { href: '#compare', label: t('nav.compare') },
    { href: '#features', label: t('nav.features') },
    { href: '#downloads', label: t('nav.downloads') },
    { href: '/readme/', label: t('nav.readme') },
    { href: 'https://github.com/sahadev/GitMemo', label: t('nav.github'), external: true },
  ]

  const closeMenu = () => setMenuOpen(false)

  return (
    <header className="nav">
      <div className="nav__inner">
        <Brand />

        <nav className="nav__links" aria-label="Sections">
          {links.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="nav__link"
              {...(link.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
            >
              {link.label}
            </a>
          ))}
        </nav>

        <div className="nav__actions">
          <button
            type="button"
            className="icon-btn"
            onClick={toggleTheme}
            aria-label={t('nav.theme')}
            title={t('nav.theme')}
          >
            <Sun size={15} className="theme-icon--sun" aria-hidden="true" />
            <Moon size={15} className="theme-icon--moon" aria-hidden="true" />
          </button>

          <div className="lang" role="group" aria-label={t('nav.lang')}>
            <button
              type="button"
              className={`lang__btn${lang === 'en' ? ' is-active' : ''}`}
              onClick={() => setLang('en')}
              aria-pressed={lang === 'en'}
            >
              EN
            </button>
            <button
              type="button"
              className={`lang__btn${lang === 'zh' ? ' is-active' : ''}`}
              onClick={() => setLang('zh')}
              aria-pressed={lang === 'zh'}
            >
              中文
            </button>
          </div>

          <a href="#downloads" className="btn btn--primary btn--sm nav__cta">
            {t('nav.cta')}
          </a>

          <button
            type="button"
            className="icon-btn nav__menu-btn"
            onClick={() => setMenuOpen((open) => !open)}
            aria-label={menuOpen ? t('nav.close') : t('nav.menu')}
            aria-expanded={menuOpen}
            aria-controls="mobile-nav"
          >
            {menuOpen ? <X size={16} aria-hidden="true" /> : <Menu size={16} aria-hidden="true" />}
          </button>
        </div>
      </div>

      {menuOpen ? (
        <div id="mobile-nav" className="nav__mobile is-open">
          {links.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="nav__mobile-link"
              onClick={closeMenu}
              {...(link.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
            >
              {link.label}
            </a>
          ))}
          <a href="#downloads" className="btn btn--primary" onClick={closeMenu}>
            {t('nav.cta')}
          </a>
        </div>
      ) : null}
    </header>
  )
}
