import React from "react";
import { LegalPage } from "../components/LegalPage";

const CONTACT = import.meta.env.VITE_CONTACT_EMAIL || "the contact details on our website";

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy" updated="3 December 2026">
      <p>
        ClassPresenter ("we", "us") is a presentation timer and slide presenter made by Sommyart Imagery in
        Nigeria. This policy explains what information the website and the Android app collect, why, and the
        choices you have.
      </p>

      <h2>Information we collect</h2>
      <ul>
        <li>
          <strong>Account details:</strong> your name, email address and a password (stored only as a one-way
          hash). If you sign in with Google, we receive your name and email from Google.
        </li>
        <li>
          <strong>Your content:</strong> the presentations, slide images, and music files you upload, plus the
          timer settings you choose.
        </li>
        <li>
          <strong>Canva (optional):</strong> if you connect Canva, we store an encrypted access token so we can
          export the designs you pick. We request read access to your designs only, and we never change or delete
          anything in your Canva account.
        </li>
        <li>
          <strong>Feedback:</strong> messages you send through the Send feedback button.
        </li>
        <li>
          <strong>Basic technical data:</strong> a sign-in cookie to keep you logged in, and standard server logs
          (such as time of request and error details) used to keep the service running.
        </li>
      </ul>

      <h2>How we use it</h2>
      <ul>
        <li>To run your account and show your presentations to you.</li>
        <li>To send account emails, such as a password reset code.</li>
        <li>To fix problems and improve the app.</li>
      </ul>
      <p>We do not sell your information and we do not show ads.</p>

      <h2>Who processes it for us</h2>
      <p>
        We use trusted service providers to run ClassPresenter: Vercel (hosting), Neon (database), Cloudflare
        and other cloud storage providers (file storage), Resend (email delivery), and Google or Canva only if you choose to sign in or connect with
        them. They handle data only to provide their service to us.
      </p>

      <h2>How long we keep it</h2>
      <p>
        We keep your information while your account is active. You can delete presentations at any time from the
        app. To delete your whole account and everything stored with it, contact us at {CONTACT} and we will
        remove it.
      </p>

      <h2>Your choices</h2>
      <ul>
        <li>You can view, edit and delete your presentations in the app.</li>
        <li>You can disconnect Canva at any time from the Canva option in the app.</li>
        <li>You can ask for a copy of your data or for it to be deleted.</li>
      </ul>

      <h2>Children</h2>
      <p>ClassPresenter is intended for teachers, trainers and presenters, not for children under 13.</p>

      <h2>Changes</h2>
      <p>If we change this policy, we will update the date above.</p>

      <h2>Contact</h2>
      <p>Questions or requests: {CONTACT}.</p>
    </LegalPage>
  );
}
