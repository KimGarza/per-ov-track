CREATE TABLE public.privacy_document_versions (
  document TEXT NOT NULL CHECK(document IN ('privacy','consumer_health')),
  version TEXT NOT NULL,
  effective_date TEXT NOT NULL,
  snapshot JSONB NOT NULL,
  PRIMARY KEY(document,version)
);

INSERT INTO public.privacy_document_versions(document,version,effective_date,snapshot) VALUES
('privacy','2026-12-17','December 17, 2026',$privacy${
  "version": "2026-12-17",
  "effectiveDate": "December 17, 2026",
  "operator": "Kim Garza",
  "contact": "support@crimsonrhythm.app",
  "sections": [
    [
      "Who we are",
      "Kim Garza operates Crimson Rhythm in the United States. This policy covers the app, our website, and support."
    ],
    [
      "Account and sign-in",
      "We collect your email address, verification status, account and sign-in identifiers, sign-in method, and records of when you accepted the Terms. We use them to set up and secure your account, link sign-in methods, and send verification and password-reset emails. If you choose Apple or Google, we receive the email and identifiers that the provider supplies. Apple may supply a private relay address. You can also save a preferred name, avatar, and app preferences. We use your email and optional preferred name to acknowledge signup, confirmed subscriptions, and support requests."
    ],
    [
      "Cycle tracking, journal, and reflections",
      "We process the information you enter, including period and ovulation dates, bleeding and flow, cervical mucus or discharge, symptoms and mood, and optional cycle information including pregnancy, contraception, postpartum status, and breastfeeding. We process notes, journal titles and entries, and reflection entries, which may contain sensitive health information. We use this information to show your history, estimate cycle and fertility dates, provide insights, save your entries, and sync them across your devices."
    ],
    [
      "Billing, support, and security",
      "Apple or Google processes in-app payments. We use product and purchase information, subscription state, and an app billing identifier to manage and restore access. We use a keyed identifier derived from your email and the original free-access dates to prevent repeat free trials. We keep limited records of completed signups and deletions, and may flag repeated account recreation for review. We receive your email and the details you send when you contact support. We use IP addresses for rate limiting public verification-code and password-recovery requests, and keep temporary account verification, recovery, and security records."
    ],
    [
      "Service providers and storage",
      "Amazon Web Services provides infrastructure, cloud data storage, Amazon Cognito authentication, and Amazon SES account and support email. Apple and Google provide sign-in or process store purchases when selected. RevenueCat receives an app billing identifier and purchase information to verify subscriptions. The sign-in and billing providers do not receive cycle or journal entries. We require providers processing data on our behalf to protect it and limit its use to the services they provide. We do not sell personal information, use it for targeted advertising, or use third-party analytics SDKs. The app does not change its operation in response to browser Do Not Track signals, and we do not allow other parties to track your activity over time and across unrelated services through the app."
    ],
    [
      "Device storage and sync",
      "iOS and Android store synchronized records and pending edits with a device-held encryption key. On the web, records are stored in browser storage restricted to the site’s origin. We use encrypted connections for cloud sync. Edits that have not synced may be lost if the app is removed or its storage is cleared."
    ],
    [
      "Retention and deletion",
      "We keep account information and synced entries while needed to provide your account. You can edit entries or clear cycle history in the app. Support records in the application database enter routine cleanup once they are more than 90 days old. We normally keep support emails for at least 60 days and may keep them longer to resolve an issue or satisfy a legal obligation, subject to applicable deletion rights. Production automated database backups are configured for 14 days. Production manual and final RDS snapshots are managed separately and are eligible for cleanup after 30 days. Backup copies can contain deleted records until they expire or are removed."
    ],
    [
      "Delete your account",
      "Open My Account, then Account options, then Delete account. You can also email us from your registered email with the subject Account deletion. We may verify ownership. Deletion removes active app account records and synced cycle and journal entries. We keep limited deletion records to prevent old sessions from restoring the account, and a separate keyed email identifier and original free-access dates to prevent repeated trials. These records contain no cycle or journal entries. Apple and Google subscriptions must be canceled separately through the store."
    ],
    [
      "Requests and policy changes",
      "Email support@crimsonrhythm.app for privacy questions or to exercise rights that apply to you. To appeal a decision, reply to the decision email. We post policy updates here and give notice or request fresh consent when required. See the separate Consumer Health Data Privacy Policy for additional information."
    ]
  ]
}$privacy$::jsonb),
('consumer_health','2026-12-17','December 17, 2026',$health${
  "version": "2026-12-17",
  "effectiveDate": "December 17, 2026",
  "operator": "Kim Garza",
  "contact": "support@crimsonrhythm.app",
  "sections": [
    [
      "Health information and sources",
      "We collect cycle dates, bleeding and flow, ovulation observations, cervical mucus or discharge, symptoms and mood, cycle profile answers about contraception, pregnancy, postpartum status or breastfeeding, and health information you choose to include in journal entries, reflections, or support requests. We collect this directly from you and from your app submissions during synchronization. The app derives cycle history, estimated period and fertility dates, and related insights from the records you enter. We associate these records with your account identifier so they belong to the right account."
    ],
    [
      "How we use and store your health data",
      "We use the cycle and journal information you enter to provide the tracking, predictions, insights, storage and sync you request. Amazon Web Services processes this data on our behalf to host, store and sync it. If you include health details in a request to support, our support email service also processes those details to deliver the message. We do not sell consumer health data or disclose cycle and journal entries to advertisers, sign-in providers, billing providers, or affiliates. We disclose additional uses and obtain consent where required by law."
    ],
    [
      "Your health data rights",
      "Contact support@crimsonrhythm.app for questions or to exercise applicable consumer health data rights, including deletion or withdrawing consent where applicable. You can delete your account in My Account → Account options → Delete account. We may verify your identity. To appeal a decision, reply to the decision email and ask us to review it."
    ]
  ]
}$health$::jsonb);

-- Materialize the previously bundled Terms without changing the text.
UPDATE public.terms_documents SET sections=$previous$[
  [
    "About these terms",
    "Kim Garza operates Crimson Rhythm in the United States. These Terms of Service cover your use of Crimson Rhythm, including the app and its account services. For help, contact support@crimsonrhythm.app. Our Privacy Policy explains how we handle personal information."
  ],
  [
    "Your account",
    "Keep your sign-in credentials secure and tell us if you think someone else has accessed your account. Use Crimson Rhythm lawfully and only submit information you have permission to share."
  ],
  [
    "Cycle predictions and health decisions",
    "Crimson Rhythm provides personal cycle tracking, journaling, and optional faith content. Period and ovulation predictions are estimates. They cannot confirm ovulation and should not be relied on for contraception. The app does not diagnose or treat a condition. Talk with a qualified healthcare professional about medical decisions."
  ],
  [
    "Free access and paid subscriptions",
    "Free access lasts 72 hours from the first verified sign-in for your account email. It ends without charging you unless you separately choose to buy a subscription. Deleting and recreating an account with the same email does not restart free access. The purchasing store shows your price and billing interval before you confirm. Paid subscriptions renew automatically until canceled through Apple or Google, whichever processed the purchase. Canceling normally leaves access through the paid period. Deleting your account or uninstalling the app does not cancel a store subscription. Request refunds through the purchasing store, subject to your rights under applicable law."
  ],
  [
    "Access and your entries",
    "You own what you enter. You allow us to store, process, and sync your entries to operate the service as described in the Privacy Policy. After free or paid access ends, your calendar and journal are locked until you have active access again. The end of access alone does not delete saved data. For privacy requests, including a request for a copy of your data where applicable, contact support@crimsonrhythm.app."
  ],
  [
    "Offline use and account deletion",
    "Offline tracking requires prior online verification. Offline access expires at or before your verified access deadline. Edits saved only on your device may be lost if you clear its storage or uninstall before syncing. Confirming account deletion ends access and starts deletion. If a service needed for deletion is temporarily unavailable, the app will continue processing the request. The Privacy Policy explains retained records and backups."
  ],
  [
    "Changes and consumer rights",
    "We will post changes to these Terms and may ask you to review and accept a new version before continuing to use the app. You may contact support@crimsonrhythm.app about a concern or use a court or other process available under applicable law. These Terms preserve rights and remedies that applicable law does not allow us to limit."
  ]
]$previous$::jsonb
WHERE version='2026-12-02' AND sections IS NULL;

INSERT INTO public.terms_documents(version,effective_date,sections)
VALUES('2026-12-17','December 17, 2026',$terms$[
  [
    "About these terms",
    "Kim Garza operates Crimson Rhythm in the United States. These Terms of Service cover your use of Crimson Rhythm, including the app and its account services. For help, contact support@crimsonrhythm.app. Our Privacy Policy explains how we handle personal information."
  ],
  [
    "Your account",
    "Keep your sign-in credentials secure and tell us if you think someone else has accessed your account. Use Crimson Rhythm lawfully and only submit information you have permission to share."
  ],
  [
    "Cycle predictions and health decisions",
    "Crimson Rhythm provides personal cycle tracking, journaling, and optional faith content. Period and ovulation predictions are estimates. They cannot confirm ovulation and should not be relied on for contraception. The app does not diagnose or treat a condition. Talk with a qualified healthcare professional about medical decisions."
  ],
  [
    "Free access and paid subscriptions",
    "Free access lasts 72 hours from the first verified sign-in for your account email. It ends without charging you unless you separately choose to buy a subscription. Deleting and recreating an account with the same email does not restart free access. The purchasing store shows your price and billing interval before you confirm. Paid subscriptions renew automatically until canceled through Apple or Google, whichever processed the purchase. Canceling normally leaves access through the paid period. Deleting your account or uninstalling the app does not cancel a store subscription. Request refunds through the purchasing store, subject to your rights under applicable law."
  ],
  [
    "Access and your entries",
    "You own what you enter. You allow us to store, process, and sync your entries to operate the service as described in the Privacy Policy. After free or paid access ends, your calendar and journal are locked until you have active access again. The end of access alone does not delete saved data. For privacy questions, contact support@crimsonrhythm.app."
  ],
  [
    "Offline use and account deletion",
    "Offline tracking requires prior online verification. Offline access expires at or before your verified access deadline. Edits saved only on your device may be lost if you clear its storage or uninstall before syncing. Confirming account deletion ends access and starts deletion. If a service needed for deletion is temporarily unavailable, the app will continue processing the request. The Privacy Policy explains retained records and backups."
  ],
  [
    "Changes and consumer rights",
    "We will post changes to these Terms and may ask you to review and accept a new version before continuing to use the app. You may contact support@crimsonrhythm.app about a concern or use a court or other process available under applicable law. These Terms preserve rights and remedies that applicable law does not allow us to limit."
  ]
]$terms$::jsonb);
UPDATE public.terms_publication SET version='2026-12-17'
WHERE singleton AND current_database() IN ('crimrhyth_dev','crimrhyth_stage','crimrhyth_prod')
  AND version IN ('2026-12-02','2026-12-16-dev-1');
