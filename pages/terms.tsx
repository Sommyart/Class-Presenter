import React from "react";
import { LegalPage } from "../components/LegalPage";

const CONTACT = import.meta.env.VITE_CONTACT_EMAIL || "the contact details on our website";

export default function TermsPage() {
  return (
    <LegalPage title="Terms of Use" updated="3 December 2026">
      <p>
        By using ClassPresenter you agree to these terms. If you do not agree, please do not use the service.
      </p>

      <h2>Your account</h2>
      <p>
        Keep your password private and give accurate details. You are responsible for activity on your account.
      </p>

      <h2>Your content</h2>
      <p>
        You keep ownership of everything you upload. You give us permission to store and display it only so the
        service can work for you. Only upload material you have the right to use, including music and images, and
        do not upload anything unlawful or harmful.
      </p>

      <h2>Acceptable use</h2>
      <ul>
        <li>Do not try to break, overload or gain unauthorised access to the service.</li>
        <li>Do not use it to share illegal content or infringe other people's rights.</li>
      </ul>

      <h2>Storage limits</h2>
      <p>Each account has a storage allowance shown in the app. We may change limits with reasonable notice.</p>

      <h2>Third-party services</h2>
      <p>
        Features that connect to Google or Canva are subject to those companies' own terms. ClassPresenter is not
        affiliated with or endorsed by Canva or Google.
      </p>

      <h2>Availability</h2>
      <p>
        We work to keep ClassPresenter running but cannot promise it will always be available or error free. Keep
        a copy of important files and test your presentation before a live session.
      </p>

      <h2>Ending your use</h2>
      <p>
        You can stop using the service at any time and ask us to delete your account. We may suspend accounts that
        break these terms.
      </p>

      <h2>Liability</h2>
      <p>
        To the extent the law allows, the service is provided "as is", and we are not liable for indirect or
        consequential losses.
      </p>

      <h2>Changes and contact</h2>
      <p>We may update these terms and will change the date above when we do. Contact: {CONTACT}.</p>
    </LegalPage>
  );
}
