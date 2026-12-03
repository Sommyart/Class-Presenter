import React, { ReactNode } from "react";
import { Link } from "react-router-dom";
import styles from "./LegalPage.module.css";

export const LegalPage = ({
  title,
  updated,
  children,
}: {
  title: string;
  updated: string;
  children: ReactNode;
}) => (
  <div className={styles.page}>
    <article className={styles.card}>
      <Link to="/" className={styles.brand}>
        <img src="/icons/icon-192.png" alt="" className={styles.brandIcon} />
        <span>
          <span className={styles.brandName}>Class</span>
          <span className={styles.brandAccent}>Presenter</span>
        </span>
      </Link>
      <h1 className={styles.title}>{title}</h1>
      <p className={styles.updated}>Last updated: {updated}</p>
      <div className={styles.body}>{children}</div>
      <nav className={styles.links}>
        <Link to="/privacy">Privacy Policy</Link>
        <Link to="/terms">Terms of Use</Link>
        <Link to="/">Home</Link>
      </nav>
    </article>
  </div>
);
