-- Publish this reacceptance exercise only in the development database.
DO $dev_only$
BEGIN
  IF current_database() = 'crimrhyth_dev' THEN
    INSERT INTO public.terms_documents (version, effective_date, sections)
    VALUES ('2026-12-16-dev-1', 'December 16, 2026', $document$[
  [
    "About these terms",
    "Kim Garza operates Crimson Rhythm in the United States. These Terms of Service cover your use of Crimson Rhythm, including the app and its account services. For help, contact support@crimsonrhythm.app. Our Privacy Policy explains how we handle personal information."
  ],
  [
    "Your account",
    "Keep your sign-in credentials secure and tell us if you suspect someone else has signed in to your account. Use Crimson Rhythm lawfully and only submit information you have permission to share."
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
]$document$::jsonb)
    ON CONFLICT (version) DO NOTHING;

    UPDATE public.terms_publication
       SET version = '2026-12-16-dev-1'
     WHERE singleton AND version = '2026-12-02';
  END IF;
END
$dev_only$;
