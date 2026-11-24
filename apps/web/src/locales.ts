export type Lang = 'bn' | 'en'
export const copy = {
  bn: {
    name: 'অভিযোগহাব', tagline: 'অনলাইন হয়রানির ঘটনা নিজের নিয়ন্ত্রণে নথিবদ্ধ করুন',
    prototype: 'শিক্ষার্থী প্রকল্পের প্রোটোটাইপ · জরুরি সেবা বা পুলিশ ব্যবস্থা নয়',
    report: 'ঘটনা জানান', track: 'অবস্থা দেখুন', staff: 'কর্মীদের প্রবেশ',
    help: 'তাৎক্ষণিক সহায়তা', emergency: 'তাৎক্ষণিক বিপদে ৯৯৯। নারী ও শিশু সহায়তায় ১০৯।',
    helpNote: 'সরকারি উৎস ৫ নভেম্বর ২০২৬ তারিখে দেখা হয়েছে।', source999: '৯৯৯ উৎস', source109: '১০৯ উৎস',
    intro: 'অনলাইন হয়রানির কথা গোপনে জানান।', introBody: 'নাগরিক অ্যাকাউন্টে পরিচয় যাচাই করে প্রতিবেদন তৈরি করুন। NID ও ব্যক্তিগত তথ্য এনক্রিপ্ট করা থাকে এবং সাধারণ পর্যালোচনা সারিতে দেখা যায় না।',
    anonymous: 'নিবন্ধিত নাগরিক', anonymousText: 'প্রথম প্রতিবেদন দেওয়ার আগে পরিচয়ের তথ্য মিলিয়ে যোগাযোগের তথ্য লিখুন। ঘটনার বর্ণনায় নিজের পরিচয় লিখবেন না।',
    confidential: 'এনক্রিপ্টেড পরিচয়', confidentialText: 'NID নথি ও পরিচয় তথ্য আলাদা ব্যক্তিগত স্টোরেজে এনক্রিপ্ট করা হয়। OCR ফল নাগরিক নিজে নিশ্চিত করেন।',
    verified: 'সম্মতিভিত্তিক প্রকাশ', verifiedText: 'সাধারণ কর্মী সারিতে NID দেখা যায় না। নির্দিষ্ট সম্মতি ছাড়া নিযুক্ত কর্মকর্তার কাছে যোগাযোগ তথ্য প্রকাশ করা হয় না।',
    title: 'ঘটনার ছোট শিরোনাম', description: 'কী ঘটেছে লিখুন', target: 'আমি লক্ষ্য ব্যক্তি বা অনুমোদিত প্রতিনিধি',
    submit: 'প্রতিবেদন তৈরি করুন', titleHint: 'কমপক্ষে ৪ অক্ষর', descriptionHint: 'কমপক্ষে ২০ অক্ষর; নিজের পরিচয় লিখবেন না',
    saving: 'সংরক্ষণ হচ্ছে…', saved: 'এই তথ্য এখনই সংরক্ষণ করুন', caseId: 'অভিযোগ নম্বর', passphrase: 'ছয় শব্দের গোপন বাক্য',
    passWarning: 'এই বাক্য আর দেখানো হবে না। হারালে পুনরুদ্ধার করা যাবে না।',
    lookup: 'অবস্থা দেখুন', status: 'অবস্থা', severity: 'গুরুত্ব', timeline: 'ঘটনার ধাপ',
    privacy: 'গোপনীয়তার স্তর', back: 'ফিরে যান', switchLang: 'English',
    email: 'কর্মীর ইমেইল', password: 'পাসওয়ার্ড', code: 'অথেনটিকেটর কোড', login: 'প্রবেশ করুন',
    logout: 'প্রস্থান', staffShell: 'কর্মী সেশন', staffShellText: 'পর্যালোচনার কাজ সক্রিয়। পুলিশ পাইলট এখনো সক্রিয় নয়।',
    error: 'অনুরোধটি সম্পন্ন হয়নি। তথ্য যাচাই করে আবার চেষ্টা করুন।',
    notLegal: 'এখানে আইনগত পরামর্শ দেওয়া হয় না। জরুরি বিপদে স্থানীয় জরুরি সেবায় যোগাযোগ করুন।',
  },
  en: {
    name: 'Obhijughub', tagline: 'Document online harm on your terms',
    prototype: 'Student prototype · not an emergency or police service',
    report: 'Start a report', track: 'Track a case', staff: 'Staff sign in',
    help: 'Immediate help', emergency: 'For immediate danger call 999. For women and children support call 109.',
    helpNote: 'Government sources checked on 5 November 2026.', source999: '999 source', source109: '109 source',
    intro: 'Report online harassment privately.', introBody: 'Verify your identity in a citizen account before creating a report. NID and profile details are encrypted and do not appear in the normal review queue.',
    anonymous: 'Registered citizen', anonymousText: 'Confirm your identity details and enter your contact information before your first report. Keep identity details out of the incident description.',
    confidential: 'Encrypted identity', confidentialText: 'NID documents and profile details are encrypted in private identity storage. The citizen confirms every OCR result.',
    verified: 'Consent-based disclosure', verifiedText: 'NID is not shown in ordinary staff queues. Contact details require specific consent before an assigned officer can view them.',
    title: 'Short incident title', description: 'Describe what happened', target: 'I am the targeted person or authorised representative',
    submit: 'Create report', titleHint: 'At least 4 characters', descriptionHint: 'At least 20 characters; do not include your identity',
    saving: 'Saving…', saved: 'Save this information now', caseId: 'Complaint ID', passphrase: 'Six-word passphrase',
    passWarning: 'This passphrase is shown only once and cannot be recovered.',
    lookup: 'View status', status: 'Status', severity: 'Severity', timeline: 'Timeline',
    privacy: 'Privacy level', back: 'Go back', switchLang: 'বাংলা',
    email: 'Staff email', password: 'Password', code: 'Authenticator code', login: 'Sign in',
    logout: 'Sign out', staffShell: 'Staff session', staffShellText: 'Reviewer workflows are active. The police pilot is not active yet.',
    error: 'The request could not be completed. Check the details and try again.',
    notLegal: 'This service does not provide legal advice. Contact local emergency services if you are in immediate danger.',
  },
} as const

export const authText = {
  bn: {
    title: 'নাগরিক অ্যাকাউন্ট', intro: 'প্রতিবেদন তৈরি করতে একটি যাচাইকৃত নাগরিক অ্যাকাউন্ট প্রয়োজন।',
    login: 'প্রবেশ করুন', register: 'নতুন অ্যাকাউন্ট', email: 'ইমেইল', password: 'পাসওয়ার্ড',
    passwordHint: 'অন্তত ১২ অক্ষর; ইমেইলের পাসওয়ার্ড ব্যবহার করবেন না।', busy: 'অপেক্ষা করুন…',
    invalidEmail: 'সঠিক ইমেইল ঠিকানা লিখুন।', shortPassword: 'পাসওয়ার্ডে অন্তত ১২টি অক্ষর থাকতে হবে।',
    policy: 'পাঁচটি মানব-পর্যালোচনায় মিথ্যা প্রমাণিত প্রতিবেদন ৩০ দিনের মধ্যে হলে অ্যাকাউন্ট স্থগিত ও আইনগত পর্যালোচনার জন্য চিহ্নিত হতে পারে। এটি স্বয়ংক্রিয় পুলিশ অভিযোগ নয়।',
  },
  en: {
    title: 'Citizen account', intro: 'A verified citizen account is required to create a report.',
    login: 'Sign in', register: 'Create account', email: 'Email', password: 'Password',
    passwordHint: 'At least 12 characters. Do not use your email password.', busy: 'Working…',
    invalidEmail: 'Enter a valid email address.', shortPassword: 'Password must contain at least 12 characters.',
    policy: 'Five reports confirmed false by human reviewers within 30 days may suspend the account and flag it for legal review. This does not automatically contact police.',
  },
}

export const onboardingText = {
  bn: {
    title: 'পরিচয় যাচাই সম্পন্ন করুন', intro: 'প্রথমবার প্রতিবেদন দেওয়ার আগে ন্যূনতম পরিচয় তথ্য ও জাতীয় পরিচয়পত্র যাচাই প্রয়োজন।',
    step1: '১ · পরিচয়পত্র পড়ুন', step2: '২ · তথ্য নিশ্চিত করুন', upload: 'NID ছবি বা PDF',
    uploadHint: 'PNG, JPEG বা সর্বোচ্চ ৩ পাতার PDF · সর্বোচ্চ ১০ MB', extract: 'পরিচয় তথ্য পড়ুন',
    local: 'OCR অভিযোগহাবের ব্যক্তিগত ব্যাকএন্ডে চলে। আপনার NID কোনো তৃতীয় পক্ষের OCR সেবায় পাঠানো হয় না।',
    candidate: 'সম্ভাব্য NID নম্বর', confirm: 'NID দেখে নম্বরটি নিশ্চিত করুন', name: 'পূর্ণ নাম', phone: 'মোবাইল নম্বর',
    dob: 'জন্মতারিখ', district: 'জেলা', finish: 'পরিচয় যাচাই সম্পন্ন করুন', busy: 'অপেক্ষা করুন…',
    ocrMiss: 'OCR কিছু তথ্য খুঁজে পায়নি। NID দেখে অনুপস্থিত তথ্য লিখুন।', warning: 'OCR ভুল হতে পারে। জমা দেওয়ার আগে প্রতিটি তথ্য NID-এর সঙ্গে মিলিয়ে দেখুন।',
    suggestions: 'OCR-এর প্রস্তাব · NID দেখে নিশ্চিত করুন', manual: 'যোগাযোগের তথ্য নিজে লিখুন',
  },
  en: {
    title: 'Complete identity verification', intro: 'Minimum identity details and National ID verification are required before your first report.',
    step1: '1 · Read identity document', step2: '2 · Confirm details', upload: 'NID image or PDF',
    uploadHint: 'PNG, JPEG, or a PDF up to 3 pages · maximum 10 MB', extract: 'Read identity details',
    local: 'OCR runs in ObhijugHub’s private backend. Your NID is not sent to a third-party OCR service.',
    candidate: 'Possible NID number', confirm: 'Confirm the number against your NID', name: 'Full name', phone: 'Mobile number',
    dob: 'Date of birth', district: 'District', finish: 'Complete identity verification', busy: 'Working…',
    ocrMiss: 'OCR could not find every field. Enter missing details while looking at your NID.', warning: 'OCR can be wrong. Check every suggested field against your NID before continuing.',
    suggestions: 'OCR suggestions · confirm against your NID', manual: 'Enter contact details manually',
  },
}

export const workspaceText = {
  bn: { messages: 'বার্তা', noMessages: 'এখনো কোনো বার্তা নেই।', send: 'বার্তা পাঠান',
    message: 'আপনার বার্তা', evidence: 'প্রমাণ সংরক্ষণ', select: 'ফাইল বাছুন',
    approve: 'আমি এই ফাইলটি জমা দিতে অনুমোদন দিচ্ছি', upload: 'অনুমোদিত ফাইল সংরক্ষণ করুন',
    noEvidence: 'এখনো কোনো প্রমাণ সংরক্ষিত হয়নি।', download: 'যাচাই করে ডাউনলোড',
    localTime: 'স্থানীয় সার্ভার সময়; বিশ্বস্ত টাইমস্ট্যাম্প নেই',
    demo: 'ডেভেলপমেন্ট ডেমো: এই OTP ফোনে পাঠানো হয় না; এখানে দেখানো হয়।',
    upgrade: 'পরিচয়ের স্তর উন্নত করুন', phone: 'মোবাইল নম্বর', startOtp: 'ডেমো OTP তৈরি করুন',
    otp: 'OTP কোড', verify: 'কোড যাচাই করুন', level: 'নতুন স্তর', name: 'নাম (স্তর ৩)',
    representative: 'প্রতিনিধির লিখিত অনুমোদনের বিবরণ (ঐচ্ছিক)', saveIdentity: 'পরিচয় সংরক্ষণ করুন',
    done: 'পরিচয়ের স্তর পরিবর্তিত হয়েছে।', loading: 'অপেক্ষা করুন…',
    draft: 'অভিযোগের খসড়া', approveDraft: 'খসড়া অনুমোদন করুন', draftWarning: 'প্রতিটি তথ্য যাচাই করুন। মিথ্যা অভিযোগের আইনগত পরিণতি হতে পারে। এটি আইনগত পরামর্শ নয়।',
    downloadPack: 'PDF প্রতিবেদন ডাউনলোড', consent: 'পরিচয় প্রকাশের সম্মতি',
    consentNote: 'শুধু আপনার মামলায় নিযুক্ত কর্মকর্তাকে নির্দিষ্ট উদ্দেশ্যে পরিচয় দেখানো হবে।',
    purpose: 'কেন পরিচয় প্রয়োজন', fields: 'যে তথ্য দেখাতে চান', grant: 'সম্মতি দিন', revoke: 'সম্মতি প্রত্যাহার',
    witnesses: 'সাক্ষী আমন্ত্রণ', witnessLabel: 'সাক্ষীকে চিনতে আপনার দেওয়া নাম', relationship: 'ঘটনার সঙ্গে সম্পর্ক', inviteWitness: 'গোপন সাক্ষী টোকেন তৈরি করুন', witnessToken: 'এই টোকেন সাক্ষীকে ব্যক্তিগতভাবে দিন', noWitnesses: 'এখনো কোনো সাক্ষী আমন্ত্রণ নেই।',
    raiseSeverity: 'গুরুত্ব বাড়ানোর অনুরোধ', severityReason: 'কেন জরুরি হয়েছে', requestRaise: 'গুরুত্ব বাড়ান',
    reopen: 'বন্ধ হওয়া প্রতিবেদন পুনরায় খুলুন (৩০ দিনের মধ্যে)', reopenReason: 'পুনরায় খোলার কারণ', requestReopen: 'পুনরায় খুলুন',
  },
  en: { messages: 'Case messages', noMessages: 'No messages yet.', send: 'Send message',
    message: 'Your message', evidence: 'Preserve evidence', select: 'Choose a file',
    approve: 'I approve submitting this file', upload: 'Preserve approved file',
    noEvidence: 'No evidence has been preserved yet.', download: 'Verify and download',
    localTime: 'Local server time; no trusted timestamp',
    demo: 'Development demo: the OTP is shown here and is not sent to the phone.',
    upgrade: 'Upgrade identity level', phone: 'Mobile number', startOtp: 'Create demo OTP',
    otp: 'OTP code', verify: 'Verify code', level: 'New level', name: 'Name (Level 3)',
    representative: 'Written representative authorisation details (optional)', saveIdentity: 'Save identity',
    done: 'Identity level updated.', loading: 'Working…',
    draft: 'Complaint draft', approveDraft: 'Approve draft', draftWarning: 'Check every statement. A false complaint may have legal consequences. This is not legal advice.',
    downloadPack: 'Download PDF report pack', consent: 'Identity disclosure consent',
    consentNote: 'Only the officer assigned to your case can view the selected fields for the stated purpose.',
    purpose: 'Purpose of disclosure', fields: 'Fields to disclose', grant: 'Grant consent', revoke: 'Revoke consent',
    witnesses: 'Witness invitations', witnessLabel: 'Private label for this witness', relationship: 'Relationship to the incident', inviteWitness: 'Create private witness token', witnessToken: 'Share this token privately with the witness', noWitnesses: 'No witness invitations yet.',
    raiseSeverity: 'Raise case severity', severityReason: 'Why this is more urgent', requestRaise: 'Raise severity',
    reopen: 'Reopen a closed case (within 30 days)', reopenReason: 'Reason for reopening', requestReopen: 'Reopen case',
  },
}

export const directoryText = {
  bn: { heading: 'সহায়তার পথ', intro: 'কোনো সেবা বা প্ল্যাটফর্মে আপনার হয়ে স্বয়ংক্রিয় প্রতিবেদন পাঠানো হয় না।', source: 'উৎস', verified: 'সর্বশেষ যাচাই', offline: 'অফলাইনে জরুরি নম্বর দেখানো হচ্ছে।', platform: 'প্ল্যাটফর্মে নিজে প্রতিবেদন করুন', steps: 'সংশ্লিষ্ট পোস্ট বা চ্যাট খুলুন → Report/অভিযোগ বিকল্প বাছুন → উপযুক্ত কারণ নির্বাচন করে পাঠান। আগে প্রয়োজনীয় তথ্য নিজের কাছে সংরক্ষণ করুন।' },
  en: { heading: 'Support options', intro: 'No report is submitted to a service or platform on your behalf.', source: 'Source', verified: 'Last checked', offline: 'Showing offline emergency numbers.', platform: 'Report to a platform yourself', steps: 'Open the relevant post or chat → choose Report → select the reason and submit. Preserve any needed context first.' },
}

export const witnessText = {
  bn: { title: 'সাক্ষীর বক্তব্য', intro: 'আমন্ত্রণের গোপন টোকেন লিখুন। মামলার ন্যূনতম তথ্যই দেখানো হবে।', token: 'সাক্ষী টোকেন', open: 'আমন্ত্রণ দেখুন', statement: 'আপনি নিজে কী দেখেছেন লিখুন', contact: 'আপনার ফোন বা ইমেইল (ঐচ্ছিক)', consent: 'এই মামলায় নিযুক্ত কর্মকর্তা প্রয়োজনে আমার সঙ্গে যোগাযোগ করতে পারবেন', truth: 'আমার জানা ও বিশ্বাস অনুযায়ী এই বক্তব্য সত্য ও সঠিক।', send: 'বক্তব্য জমা দিন', sent: 'আপনার বক্তব্য সংরক্ষিত হয়েছে।', busy: 'অপেক্ষা করুন…' },
  en: { title: 'Witness statement', intro: 'Enter the private invitation token. Only minimum case context is displayed.', token: 'Witness token', open: 'Open invitation', statement: 'Describe only what you personally saw', contact: 'Your phone or email (optional)', consent: 'The officer assigned to this case may contact me if needed', truth: 'To the best of my knowledge and belief, this statement is true and accurate.', send: 'Submit statement', sent: 'Your statement has been preserved.', busy: 'Working…' },
}

export const ui = {
  bn: {
    witnessTitle: "সাক্ষীর বক্তব্য",
    signInFirst: "প্রথমে নাগরিক অ্যাকাউন্টে প্রবেশ করুন।",
    skip: "মূল অংশে যান",
    mainNav: "প্রধান",
    witness: "সাক্ষী",
    citizenLogout: "নাগরিক অ্যাকাউন্ট থেকে প্রস্থান",
    privacyLevels: "গোপনীয়তার স্তর",
    safetyConcerns: "তাৎক্ষণিক নিরাপত্তার বিষয় (যদি প্রযোজ্য হয়)",
    safetyHint: "এই বিষয়গুলোর কোনোটি থাকলে ফর্ম শেষ করার আগে নিচের জরুরি সহায়তার তথ্য দেখুন।",
    created: "প্রতিবেদন তৈরি হয়েছে",
    showPhrase: "পাসফ্রেজ দেখুন",
    hidePhrase: "পাসফ্রেজ লুকান",
    showPassword: "পাসওয়ার্ড দেখুন",
    hidePassword: "পাসওয়ার্ড লুকান",
    chooseFile: "একটি ফাইল বাছুন।",
    documentSize: "ফাইল ১০ MB-এর বেশি।",
    sourceUrl: "উৎসের লিংক (ঐচ্ছিক)",
    loading: "লোড হচ্ছে…",
    retry: "আবার চেষ্টা করুন",
    updated: "পরিবর্তন সংরক্ষিত হয়েছে।",
    refresh: "হালনাগাদ করুন",
    network: "সংযোগ ব্যর্থ হয়েছে। সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।",
    invalid: "চিহ্নিত ঘরটি যাচাই করুন।",
    required: "এই ঘরটি পূরণ করুন।",
    confirm: "এগিয়ে যেতে এই ঘরে টিক দিন।",
    format: "এই তথ্যের বিন্যাস যাচাই করুন।",
    expired: "সেশনের মেয়াদ শেষ হয়েছে। এগিয়ে যেতে আবার প্রবেশ করুন।",
    denied: "এই কাজের অনুমতি আপনার নেই।",
    duplicateNid: "এই পরিচয়টি একটি অ্যাকাউন্টের সঙ্গে যুক্ত। নম্বর যাচাই করুন অথবা আগের অ্যাকাউন্টে প্রবেশ করুন।",
    badFile: "সঠিক PNG, JPEG বা PDF বাছুন (সর্বোচ্চ তিন পৃষ্ঠা ও ১০ MB)।",
    badNid: "১০, ১৩ বা ১৭ সংখ্যার NID নম্বর লিখুন।",
    badPhone: "সঠিক বাংলাদেশি মোবাইল নম্বর লিখুন।",
    badLogin: "ইমেইল ও পাসওয়ার্ড যাচাই করুন।",
    suspended: "আপনার অ্যাকাউন্ট স্থগিত। অভিযোগ নম্বর ও গোপন বাক্য দিয়ে অবস্থা দেখে আপিল করতে পারেন।",
    badCase: "অভিযোগ নম্বর ও ছয় শব্দের গোপন বাক্য যাচাই করুন।",
    conflict: "তথ্যের পরিবর্তন হয়েছে। হালনাগাদ করে অবস্থা দেখুন।",
    tooLarge: "ফাইলটির আকার অনুমোদিত সীমার বেশি।",
    invalidInvite: "আমন্ত্রণটি অকার্যকর, বাতিল অথবা মেয়াদোত্তীর্ণ। নতুন আমন্ত্রণের জন্য প্রতিবেদনকারীকে বলুন।",
    duplicateEmail: "এই ইমেইলে অ্যাকাউন্ট আছে। এগিয়ে যেতে প্রবেশ করুন।",
    unavailable: "এই সেবা এখন পাওয়া যাচ্ছে না। পরে চেষ্টা করুন।",
    ocrUnavailable: "এই সার্ভারে ছবির লেখা পড়া যাচ্ছে না। লেখা-যুক্ত PDF দিন অথবা পরে চেষ্টা করুন।",
    replace: "অন্য নথি বাছুন",
    confirmIdentity: "নিজের নথির সঙ্গে নম্বর, নাম ও জন্মতারিখ মিলিয়েছি।",
    savedPass: "আমি অভিযোগ নম্বর ও গোপন বাক্য সংরক্ষণ করেছি।",
    how: "প্রতিবেদন দেওয়ার ধাপ",
    steps: "প্রবেশ করে পরিচয় নিশ্চিত করুন। কী ঘটেছে লিখুন। পরে অবস্থা দেখতে অভিযোগ নম্বর ও ছয় শব্দের গোপন বাক্য সংরক্ষণ করুন।",
    resources: "সহায়তা নির্দেশিকা",
    noDirectory: "এখনও কোনো সহায়তার তথ্য প্রকাশিত হয়নি।",
    notices: "বিজ্ঞপ্তি",
    noNotices: "এখনও বিজ্ঞপ্তি নেই।",
    mark: "পঠিত হিসেবে চিহ্নিত করুন",
    read: "পঠিত",
    unread: "অপঠিত",
    previous: "নতুনগুলো",
    next: "পুরোনোগুলো",
    cancelInvite: "আমন্ত্রণ বাতিল করুন",
    expires: "মেয়াদ শেষ",
    ownerOnly: "প্রতিবেদনকারীর অ্যাকাউন্টে প্রবেশ করলে সাক্ষীর আমন্ত্রণ দেখা যাবে।",
    noDraft: "পর্যালোচক এখনও খসড়া প্রস্তুত করেননি।",
    noConsents: "তথ্য প্রকাশের কোনো সক্রিয় সম্মতি নেই।",
    finding: "মিথ্যা প্রতিবেদনের পর্যালোচনা",
    noFinding: "এই অভিযোগে কোনো সিদ্ধান্ত নথিভুক্ত হয়নি।",
    appeal: "আপিল জমা দিন",
    appealReason: "আপিলের কারণ লিখুন (৫০–৩০০০ অক্ষর)",
    appealStatus: "আপিলের অবস্থা",
    replaceToken: "অন্য আমন্ত্রণ দেখুন",
    voluntary: "অংশগ্রহণ ঐচ্ছিক। নিজে যা দেখেছেন বা পেয়েছেন তা নিজের ভাষায় লিখুন।",
    used: "এই আমন্ত্রণটি ইতিমধ্যে ব্যবহৃত হয়েছে।",
    limits: "PNG, JPEG বা PDF সর্বোচ্চ ২৫ MB, অথবা MP4 সর্বোচ্চ ১০০ MB।",
    duplicateFile: "এই ফাইলটি আগেই সংরক্ষিত হয়েছে।",
    downloaded: "ডাউনলোড শুরু হয়েছে।",
    scan: "ম্যালওয়্যার পরীক্ষার সেবা চালু নেই।",
    draftAck: "খসড়ার দুই সংস্করণই যাচাই করেছি।",
    savedMessage: "বার্তা পাঠানো হয়েছে।",
    fieldLength: "প্রয়োজনীয় অক্ষরসংখ্যা যাচাই করুন",
    caseHelp: "অভিযোগ নম্বর ও গোপন বাক্য গোপন রাখুন। অবস্থা দেখতে দুটিই লিখুন।",
    anotherCase: "অন্য অভিযোগ দেখুন",
    caseActions: "অভিযোগের কার্যক্রম",
    emailTaken: "ইমেইলটি ইতিমধ্যে ব্যবহৃত।",
    authed: "প্রবেশ করেছেন",
    extractAgain: "নথিটি যাচাই করে আবার চেষ্টা করুন।",
    integrity: "ফাইলের অখণ্ডতা যাচাই ব্যর্থ হয়েছে। ডাউনলোড করা যাবে না।",
    pending: "অপেক্ষমাণ",
    submitted: "জমা হয়েছে",
    invited: "আমন্ত্রিত",
    cancelled: "বাতিল",
    overturned: "সিদ্ধান্ত প্রত্যাহৃত",
    upheld: "সিদ্ধান্ত বহাল",
    active: "সক্রিয়",
    expiredStatus: "মেয়াদোত্তীর্ণ",
  },
  en: {
    witnessTitle: "Witness statement",
    signInFirst: "Sign in to your citizen account first.",
    skip: "Skip to content",
    mainNav: "Main",
    witness: "Witness",
    citizenLogout: "Sign out of citizen account",
    privacyLevels: "Privacy levels",
    safetyConcerns: "Immediate safety concerns (if applicable)",
    safetyHint: "If any apply, review the immediate-help information below before finishing this form.",
    created: "Report created",
    showPhrase: "Show passphrase",
    hidePhrase: "Hide passphrase",
    showPassword: "Show password",
    hidePassword: "Hide password",
    chooseFile: "Choose a file.",
    documentSize: "The file exceeds 10 MB.",
    sourceUrl: "Source URL (optional)",
    loading: "Loading…",
    retry: "Try again",
    updated: "Changes saved.",
    refresh: "Refresh",
    network: "Connection failed. Check your connection and try again.",
    invalid: "Check the highlighted field.",
    required: "Complete this field.",
    confirm: "Select this checkbox to continue.",
    format: "Check the format of this value.",
    expired: "Your session ended. Sign in again to continue.",
    denied: "You do not have access to this action.",
    duplicateNid: "This identity is already linked to an account. Check the number or sign in to the original account.",
    badFile: "Choose a valid PNG, JPEG or PDF (up to three pages and 10 MB).",
    badNid: "Enter a 10, 13 or 17 digit NID number.",
    badPhone: "Enter a valid Bangladesh mobile number.",
    badLogin: "Check your email and password.",
    suspended: "Your account is suspended. Use Track a case with your complaint ID and passphrase to view a finding or submit an appeal.",
    badCase: "Check the complaint ID and six-word passphrase.",
    conflict: "This record changed. Refresh and check its status.",
    tooLarge: "The file exceeds the upload limit.",
    invalidInvite: "This invitation is invalid, cancelled or expired. Ask the case owner for a new invitation.",
    duplicateEmail: "An account already uses this email. Sign in to continue.",
    unavailable: "This service is unavailable. Try again later.",
    ocrUnavailable: "Image reading is unavailable on this server. Try a text-based PDF or retry later.",
    replace: "Choose another document",
    confirmIdentity: "I checked the number, name and birth date against my document.",
    savedPass: "I have saved my complaint ID and passphrase.",
    how: "How reporting works",
    steps: "Sign in and confirm your identity. Describe what happened. Save your complaint ID and six-word passphrase to return for updates.",
    resources: "Support directory",
    noDirectory: "No entries have been published yet.",
    notices: "Notifications",
    noNotices: "No notifications yet.",
    mark: "Mark as read",
    read: "Read",
    unread: "Unread",
    previous: "Newer",
    next: "Older",
    cancelInvite: "Cancel invitation",
    expires: "Expires",
    ownerOnly: "Witness invitations are available to the signed-in case owner.",
    noDraft: "A reviewer has not prepared a draft yet.",
    noConsents: "No active disclosure consent.",
    finding: "False-report review",
    noFinding: "No finding has been recorded for this case.",
    appeal: "Submit an appeal",
    appealReason: "Explain why you are appealing (50–3,000 characters)",
    appealStatus: "Appeal status",
    replaceToken: "Open another invitation",
    voluntary: "Participation is voluntary. Describe what you saw or received in your own words.",
    used: "This invitation has already been used.",
    limits: "PNG, JPEG or PDF up to 25 MB, or MP4 up to 100 MB.",
    duplicateFile: "This file was already preserved.",
    downloaded: "Download started.",
    scan: "Malware scanning is unconfigured.",
    draftAck: "I have reviewed both versions of this draft.",
    savedMessage: "Message sent.",
    fieldLength: "Check the required character count",
    caseHelp: "Keep your complaint ID and passphrase private. Enter both to open your case.",
    anotherCase: "Track another case",
    caseActions: "Case activity",
    emailTaken: "Email already in use.",
    authed: "Signed in",
    extractAgain: "Check your document and try again.",
    integrity: "File integrity verification failed. Download is unavailable.",
    pending: "Pending",
    submitted: "Submitted",
    invited: "Invited",
    cancelled: "Cancelled",
    overturned: "Overturned",
    upheld: "Upheld",
    active: "Active",
    expiredStatus: "Expired",
  },
} as const

export function statusLabel(value: string, lang: Lang) {
  const statuses: Record<string, string> = {
    Submitted: 'জমা হয়েছে', Received: 'গৃহীত', 'Under Review': 'পর্যালোচনাধীন', 'In Review': 'পর্যালোচনাধীন',
    Reviewed: 'পর্যালোচিত', 'Draft ready': 'খসড়া প্রস্তুত', Closed: 'বন্ধ', Escalated: 'উচ্চতর পর্যায়ে', Reopened: 'পুনরায় খোলা', Low: 'কম', Medium: 'মাঝারি', High: 'উচ্চ', Critical: 'অতি জরুরি',
    victim: 'প্রতিবেদনকারী', reviewer: 'পর্যালোচক', administrator: 'প্রশাসক',
  }
  if (Object.hasOwn(statuses, value)) return lang === 'bn' ? statuses[value] : value
  const key = value === 'expired' ? 'expiredStatus' : value.toLowerCase()
  if (Object.hasOwn(ui[lang], key)) return ui[lang][key as keyof typeof ui.en]
  return lang === 'bn' ? statuses[value] || value : value
}

export function dateTime(value: string, lang: Lang) {
  const instant = /(?:Z|[+-]\d\d:\d\d)$/i.test(value) ? value : value + 'Z'
  return new Intl.DateTimeFormat(lang === 'bn' ? 'bn-BD' : 'en-BD', {
    timeZone: 'Asia/Dhaka', dateStyle: 'medium', timeStyle: 'short',
  }).format(new Date(instant))
}

export function problem(error: unknown, lang: Lang): string {
  const t = ui[lang]
  if (error instanceof TypeError) return t.network
  if (!(error instanceof Error)) return copy[lang].error
  const message = error.message
  const status = 'status' in error ? error.status : 0
  if (/already linked to an account/i.test(message)) return t.duplicateNid
  if (/NID number must/i.test(message)) return t.badNid
  if (/already uses this email/i.test(message)) return t.duplicateEmail
  if (/invalid email or password/i.test(message)) return t.badLogin
  if (/invalid case credentials/i.test(message)) return t.badCase
  if (/suspended/i.test(message) && status === 403) return t.suspended
  if (/session (expired|required)/i.test(message)) return t.expired
  if (/invitation is invalid or expired/i.test(message)) return t.invalidInvite
  if (/invitation has already been used/i.test(message)) return t.used
  if (/tesseract|OCR is not installed/i.test(message)) return t.ocrUnavailable
  if (/could not be read|valid PNG|NID PDF|image dimensions/i.test(message)) return t.badFile
  if (/mobile number|phone number/i.test(message)) return t.badPhone
  if (status === 403) return t.denied
  if (status === 413) return t.tooLarge
  if (status === 409) return /integrity/i.test(message) ? t.integrity : t.conflict
  if (typeof status === 'number' && status >= 500) return t.unavailable
  if (lang === 'bn' && Object.hasOwn(serverText, message)) return serverText[message]
  if (lang === 'en' && message) return message
  return copy[lang].error
}

export const safetySignals = [
  ['threat_to_life', 'প্রাণনাশের হুমকি', 'Threat to life'],
  ['sextortion', 'ছবি/ভিডিও দিয়ে ব্ল্যাকমেইল', 'Sextortion'],
  ['intimate_image', 'ব্যক্তিগত ছবি অপব্যবহার', 'Intimate-image abuse'],
  ['sexual_deepfake', 'যৌন ডিপফেক', 'Sexual deepfake'],
  ['under_18', 'লক্ষ্য ব্যক্তি ১৮ বছরের নিচে', 'Targeted person is under 18'],
  ['self_harm', 'নিজের ক্ষতির আশঙ্কা', 'Concern about self-harm'],
] as const

const serverText: Record<string, string> = {
  'Your case has an update.': 'আপনার অভিযোগে নতুন তথ্য এসেছে।',
  'Your case has a new message.': 'আপনার অভিযোগে নতুন বার্তা এসেছে।',
  'Registered citizen report submitted': 'নিবন্ধিত নাগরিকের প্রতিবেদন জমা হয়েছে।',
  'Anonymous report submitted': 'নামবিহীন প্রতিবেদন জমা হয়েছে।',
  'Draft prepared for victim review': 'প্রতিবেদনকারীর পর্যালোচনার জন্য খসড়া প্রস্তুত।',
  'Enter your full name': 'সম্পূর্ণ নাম লিখুন।',
  'Enter your district': 'জেলার নাম লিখুন।',
  'Enter a valid date of birth': 'সঠিক জন্মতারিখ লিখুন।',
  'The 30-day reopening period has ended': 'পুনরায় খোলার ৩০ দিনের সময়সীমা শেষ হয়েছে।',
  'This case already has the maximum of 10 witness invitations': 'এই অভিযোগে সর্বোচ্চ ১০টি সাক্ষী আমন্ত্রণ রয়েছে।',
  'OTP provider is not configured': 'OTP সেবা চালু নেই।',
  'Invalid or expired challenge': 'কোডটি ভুল অথবা মেয়াদ শেষ।',
  'An appeal has already been submitted for this finding': 'এই সিদ্ধান্তের বিপরীতে আপিল ইতিমধ্যে জমা হয়েছে।',
}
export function eventText(text: string, lang: Lang) {
  return lang === 'bn' && Object.hasOwn(serverText, text) ? serverText[text] : text
}
