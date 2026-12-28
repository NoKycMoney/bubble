import { UserRound } from "lucide-react";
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

export function Current() {
  return (
    <div className="telegram-preview">
      <header className="telegram-preview-topbar">
        <Brand />
        <div className="telegram-preview-actions">
          <div className="telegram-preview-counter"><UserRound size={19} />62</div>
          <div className="telegram-preview-user">
            <span className="telegram-preview-handle">@crypto_user</span>
            <span className="telegram-preview-avatar"><UserRound size={23} /></span>
          </div>
          <span className="telegram-preview-online"><i /></span>
        </div>
      </header>
    </div>
  );
}
