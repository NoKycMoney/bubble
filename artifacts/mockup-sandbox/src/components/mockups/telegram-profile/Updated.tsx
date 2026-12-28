import { useState } from "react";
import { Check, Send, UserRound, X } from "lucide-react";
import "./_group.css";

function Brand() {
  return (
    <div className="telegram-preview-brand">
      <img src="/__mockup/images/cryptobubbl-logo.webp" alt="" />
      <div className="telegram-preview-brand-copy">
        <strong>CryptoBubbl</strong>
        <small>@binance_bubble_bot</small>
      </div>
    </div>
  );
}

export function Updated() {
  const [profileOpen, setProfileOpen] = useState(true);

  return (
    <div className="telegram-preview">
      <header className="telegram-preview-topbar">
        <Brand />
        <div className="telegram-preview-actions">
          <div className="telegram-preview-counter"><UserRound size={19} />62</div>
          <button
            className="telegram-preview-user"
            type="button"
            aria-label="Открыть профиль Telegram"
            aria-expanded={profileOpen}
            onClick={() => setProfileOpen(!profileOpen)}
            style={{ border: 0, padding: 0, background: "transparent", cursor: "pointer" }}
          >
            <span className="telegram-preview-avatar"><UserRound size={23} /></span>
          </button>
          <span className="telegram-preview-online" aria-label="Telegram подключён"><i /></span>
        </div>
      </header>

      {profileOpen && (
        <section className="telegram-preview-modal" role="dialog" aria-label="Профиль Telegram">
          <button className="telegram-preview-close" type="button" aria-label="Закрыть профиль" onClick={() => setProfileOpen(false)}>
            <X size={20} />
          </button>
          <div className="telegram-preview-summary">
            <span className="telegram-preview-avatar large"><UserRound size={34} /></span>
            <div className="telegram-preview-profile-copy">
              <p className="telegram-preview-eyebrow">TELEGRAM</p>
              <h1 className="telegram-preview-name">Crypto User</h1>
              <p className="telegram-preview-username">@crypto_user</p>
            </div>
          </div>
          <div className="telegram-preview-links-heading">
            <h2>Привязки аккаунта</h2>
            <span>1 из 1</span>
          </div>
          <div className="telegram-preview-link">
            <span className="telegram-preview-send"><Send size={26} /></span>
            <div className="telegram-preview-link-copy">
              <strong>Telegram</strong>
              <small>✓ Привязан</small>
            </div>
            <span className="telegram-preview-check"><Check size={20} /></span>
          </div>
        </section>
      )}
    </div>
  );
}
