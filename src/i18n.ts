import type { StudyLanguage } from './types';

export const LANGUAGE_OPTIONS: Array<{
  code: StudyLanguage;
  label: string;
  nativeLabel: string;
}> = [
  { code: 'en', label: 'English', nativeLabel: 'English' },
  { code: 'si', label: 'Sinhala', nativeLabel: 'සිංහල' },
  { code: 'ta', label: 'Tamil', nativeLabel: 'தமிழ்' },
];

export interface UiCopy {
  appName: string;
  tagline: string;
  navLibrary: string;
  navSummarizer: string;
  navFlashcards: string;
  navPractice: string;
  navAssistant: string;
  navProgress: string;
  signOut: string;
  uploadNote: string;
  preferredLanguage: string;
  welcomeBack: string;
  materialsTitle: string;
  materialsSubtitle: string;
  emptyLibraryTitle: string;
  emptyLibraryDesc: string;
  loadSampleNote: string;
  uploadFileOrNotes: string;
  supportedFormats: string;
  titleLabel: string;
  subjectLabel: string;
  pasteNotesLabel: string;
  handwrittenToggle: string;
  analyzeAndSave: string;
  analyzing: string;
  summarizerTitle: string;
  summarizerSubtitle: string;
  shortLabel: string;
  mediumLabel: string;
  detailedLabel: string;
  generateSummary: string;
  regenerateSummary: string;
  importantPoints: string;
  keyDefinitions: string;
  documentStructure: string;
  datesFormulasFacts: string;
  summaryLanguageHint: string;
  flashcardsTitle: string;
  flashcardsSubtitle: string;
  collectionsLabel: string;
  allCards: string;
  newCollection: string;
  generateFlashcards: string;
  flipCardHint: string;
  stillLearning: string;
  mastered: string;
  newCardLabel: string;
  practiceAgain: string;
  needPracticeOnly: string;
  shuffleDeck: string;
  editCard: string;
  saveChanges: string;
  saveToCollection: string;
  savedNotice: string;
  catDefinition: string;
  catConcept: string;
  catFact: string;
  catFormula: string;
  catEvent: string;
  practiceTitle: string;
  practiceSubtitle: string;
  difficultyLabel: string;
  easy: string;
  medium: string;
  hard: string;
  questionTypesLabel: string;
  mcq: string;
  shortAnswer: string;
  structured: string;
  longAnswer: string;
  trueFalse: string;
  fillBlank: string;
  generateQuiz: string;
  submitQuiz: string;
  beyondNotesWarning: string;
  mistakeExplanationLabel: string;
  overallFeedbackLabel: string;
  revisionRecommendedLabel: string;
  sourceNotesOnlyHint: string;
  assistantTitle: string;
  assistantSubtitle: string;
  askPlaceholder: string;
  send: string;
  tutorBalanced: string;
  tutorSimple: string;
  tutorStepByStep: string;
  tutorExamples: string;
  translateToLabel: string;
  newSessionLabel: string;
  progressTitle: string;
  progressSubtitle: string;
  needsRevision: string;
  onTrack: string;
  practiceTopic: string;
  getRecommendations: string;
  revisionScheduleTitle: string;
  spacedRepetitionTitle: string;
  dueNowLabel: string;
  upcomingLabel: string;
  markReviewedLabel: string;
  nextStudySessionLabel: string;
  todayLabel: string;
  tomorrowLabel: string;
  laterLabel: string;
  navPlans: string;
  plansTitle: string;
  plansSubtitle: string;
  freePlanName: string;
  premiumMonthlyName: string;
  premiumYearlyName: string;
  currentPlanLabel: string;
  upgradeToPremiumLabel: string;
  paymentPendingBanner: string;
  paymentActivation24hNote: string;
  submitPaymentLabel: string;
  paymentHistoryTitle: string;
  notificationsTitle: string;
  cancelRenewalLabel: string;
  adminPortalLabel: string;
  dailyGoalTitle: string;
  dailyGoalSubtitle: string;
  dailyGoalTargetLabel: string;
  todayProgressLabel: string;
  goalAchievedLabel: string;
  saveGoalLabel: string;
  logStudyTimeLabel: string;
  weeklyGoalChartTitle: string;
  streakLabel: string;
}

export const UI_COPY: Record<StudyLanguage, UiCopy> = {
  en: {
    appName: 'StudyMate AI',
    tagline: 'Multilingual AI Learning Studio',
    navLibrary: 'Study Library',
    navSummarizer: 'Note Summarizer',
    navFlashcards: 'Flashcards',
    navPractice: 'Practice Questions',
    navAssistant: 'Study Assistant',
    navProgress: 'Practice & Progress',
    signOut: 'Sign Out',
    uploadNote: 'Upload Material',
    preferredLanguage: 'Study Language',
    welcomeBack: 'Your Study Workspace',
    materialsTitle: 'Uploaded Notes & Documents',
    materialsSubtitle: 'Upload PDFs, Word documents, PowerPoint decks, images, or handwritten notes.',
    emptyLibraryTitle: 'Start your study library',
    emptyLibraryDesc: 'Upload lecture slides, textbook pages, or handwritten notes to unlock summaries, flashcards, and quizzes.',
    loadSampleNote: 'Try Sample Biology Note',
    uploadFileOrNotes: 'Upload Study File or Paste Notes',
    supportedFormats: 'PDF, DOCX, PPTX, PNG, JPG, WEBP, TXT or Markdown (max 15 MB)',
    titleLabel: 'Study Title',
    subjectLabel: 'Subject',
    pasteNotesLabel: 'Or paste your study notes directly',
    handwrittenToggle: 'This image contains handwritten notes (optimize OCR)',
    analyzeAndSave: 'Analyze & Save Material',
    analyzing: 'Analyzing material...',
    summarizerTitle: 'AI Note Summarizer',
    summarizerSubtitle: 'Turn dense documents into concise summaries, key points, and definitions.',
    shortLabel: 'Short',
    mediumLabel: 'Medium',
    detailedLabel: 'Detailed',
    generateSummary: 'Generate Summary',
    regenerateSummary: 'Regenerate',
    importantPoints: 'Key Points for Revision',
    keyDefinitions: 'Important Definitions',
    documentStructure: 'Document Structure',
    datesFormulasFacts: 'Dates, Formulas & Key Facts',
    summaryLanguageHint: 'Translate summary into any study language while keeping subject terms accurate.',
    flashcardsTitle: 'AI Flashcard Studio',
    flashcardsSubtitle: 'Generate active-recall flashcards and organize them into personal study collections.',
    collectionsLabel: 'Personal Collections',
    allCards: 'All Flashcards',
    newCollection: 'New Collection',
    generateFlashcards: 'Generate Flashcards',
    flipCardHint: 'Click card to flip',
    stillLearning: 'Need Practice',
    mastered: 'Know',
    newCardLabel: 'New',
    practiceAgain: 'Practice Again',
    needPracticeOnly: 'Need Practice Only',
    shuffleDeck: 'Shuffle',
    editCard: 'Edit Card',
    saveChanges: 'Save Changes',
    saveToCollection: 'Save to Collection',
    savedNotice: 'Saved',
    catDefinition: 'Definition',
    catConcept: 'Key Concept',
    catFact: 'Important Fact',
    catFormula: 'Formula & Explanation',
    catEvent: 'Date & Event',
    practiceTitle: 'AI Examination Practice',
    practiceSubtitle: 'Generate exam-style tests strictly grounded in your uploaded notes across 5 question formats.',
    difficultyLabel: 'Difficulty Level',
    easy: 'Easy',
    medium: 'Medium',
    hard: 'Hard',
    questionTypesLabel: 'Question Formats',
    mcq: 'Multiple Choice',
    shortAnswer: 'Short Answer',
    structured: 'Long Answer',
    longAnswer: 'Long Answer',
    trueFalse: 'True / False',
    fillBlank: 'Fill in the Blank',
    generateQuiz: 'Create Practice Exam',
    submitQuiz: 'Submit & Grade Exam',
    beyondNotesWarning: 'Requires information beyond uploaded notes',
    mistakeExplanationLabel: 'Mistake Explanation',
    overallFeedbackLabel: 'Examiner Feedback',
    revisionRecommendedLabel: 'Recommended Topics for Revision',
    sourceNotesOnlyHint: 'Questions are grounded strictly in your uploaded notes without inventing facts.',
    assistantTitle: 'AI Personal Tutor',
    assistantSubtitle: 'Ask questions about your uploaded notes with simple, step-by-step explanations, examples, and instant trilingual translation.',
    askPlaceholder: 'Ask your AI tutor anything about these notes...',
    send: 'Ask Tutor',
    tutorBalanced: 'Balanced',
    tutorSimple: 'Simple Language',
    tutorStepByStep: 'Step by Step',
    tutorExamples: 'With Examples',
    translateToLabel: 'Translate:',
    newSessionLabel: 'New Session',
    progressTitle: 'Smart Revision & Learning Progress',
    progressSubtitle: 'Track study activity, quiz scores, weak topics, and spaced repetition intervals.',
    needsRevision: 'Needs Revision',
    onTrack: 'On Track',
    practiceTopic: 'Practice Weak Topic',
    getRecommendations: 'Refresh Study Plan',
    revisionScheduleTitle: 'Personalized Revision Schedule',
    spacedRepetitionTitle: 'Spaced Repetition Reminders',
    dueNowLabel: 'Due Now',
    upcomingLabel: 'Scheduled',
    markReviewedLabel: 'Mark Reviewed',
    nextStudySessionLabel: 'Next Study Session Plan',
    todayLabel: 'Today',
    tomorrowLabel: 'Tomorrow',
    laterLabel: 'Upcoming',
    navPlans: 'Plans & Billing',
    plansTitle: 'Subscription Plans & Billing',
    plansSubtitle: 'Start free, monitor your monthly AI study limits, and upgrade to Premium in Sri Lankan Rupees (LKR).',
    freePlanName: 'Free Plan',
    premiumMonthlyName: 'Premium Plan',
    premiumYearlyName: 'Premium Yearly',
    currentPlanLabel: 'Current Plan',
    upgradeToPremiumLabel: 'Upgrade to Premium',
    paymentPendingBanner: 'Your payment is awaiting administrator verification.',
    paymentActivation24hNote: 'You will be added to the relevant Premium plan within 24h after the payment confirmation.',
    submitPaymentLabel: 'Submit Payment for Verification',
    paymentHistoryTitle: 'Payment & Subscription History',
    notificationsTitle: 'Notifications',
    cancelRenewalLabel: 'Cancel Future Renewal',
    adminPortalLabel: 'Admin Portal',
    dailyGoalTitle: 'Daily Study Goal',
    dailyGoalSubtitle: 'Set how many minutes you plan to study each day and track your daily consistency.',
    dailyGoalTargetLabel: 'Planned Daily Target',
    todayProgressLabel: "Today's Study Progress",
    goalAchievedLabel: 'Daily Goal Achieved',
    saveGoalLabel: 'Save Goal',
    logStudyTimeLabel: 'Log Study Minutes',
    weeklyGoalChartTitle: '7-Day Study Goal Visualization',
    streakLabel: 'Goal Streak',
  },
  si: {
    appName: 'StudyMate AI',
    tagline: 'බහුභාෂා AI ඉගෙනුම් මැදිරිය',
    navLibrary: 'අධ්‍යයන පුස්තකාලය',
    navSummarizer: 'සටහන් සාරාංශය',
    navFlashcards: 'ෆ්ලෑෂ් කාඩ්පත්',
    navPractice: 'පුහුණු ප්‍රශ්න',
    navAssistant: 'අධ්‍යයන සහායක',
    navProgress: 'පුහුණුව සහ ප්‍රගතිය',
    signOut: 'පිටවන්න',
    uploadNote: 'සටහන් උඩුගත කරන්න',
    preferredLanguage: 'අධ්‍යයන භාෂාව',
    welcomeBack: 'ඔබේ අධ්‍යයන මැදිරිය',
    materialsTitle: 'උඩුගත කළ සටහන් සහ ලේඛන',
    materialsSubtitle: 'PDF, Word, PowerPoint, රූප හෝ අත්අකුරු සටහන් උඩුගත කරන්න.',
    emptyLibraryTitle: 'ඔබේ අධ්‍යයන පුස්තකාලය ආරම්භ කරන්න',
    emptyLibraryDesc: 'සාරාංශ, ෆ්ලෑෂ් කාඩ්පත් සහ ප්‍රශ්නාවලි සෑදීමට ඔබේ පාඩම් සටහන් උඩුගත කරන්න.',
    loadSampleNote: 'නියැදි ජීව විද්‍යා සටහනක් උත්සාහ කරන්න',
    uploadFileOrNotes: 'ගොනුවක් උඩුගත කරන්න හෝ සටහන් අලවන්න',
    supportedFormats: 'PDF, DOCX, PPTX, PNG, JPG, WEBP, TXT (උපරිම 15 MB)',
    titleLabel: 'පාඩමේ මාතෘකාව',
    subjectLabel: 'විෂය',
    pasteNotesLabel: 'නැතහොත් ඔබේ සටහන් මෙහි ලියන්න',
    handwrittenToggle: 'මෙය අත්අකුරු සටහන් රූපයකි (OCR ප්‍රශස්ත කරන්න)',
    analyzeAndSave: 'විශ්ලේෂණය කර සුරකින්න',
    analyzing: 'විශ්ලේෂණය වෙමින් පවතී...',
    summarizerTitle: 'AI සටහන් සාරාංශකරණය',
    summarizerSubtitle: 'දීර්ඝ සටහන් කෙටි සාරාංශ, වැදගත් කරුණු සහ නිර්වචන බවට පත් කරන්න.',
    shortLabel: 'කෙටි',
    mediumLabel: 'මධ්‍යම',
    detailedLabel: 'විස්තරාත්මක',
    generateSummary: 'සාරාංශය සාදන්න',
    regenerateSummary: 'නැවත සාදන්න',
    importantPoints: 'පුනරීක්ෂණය සඳහා ප්‍රධාන කරුණු',
    keyDefinitions: 'වැදගත් නිර්වචන',
    documentStructure: 'ලේඛන ව්‍යුහය',
    datesFormulasFacts: 'දින, සූත්‍ර සහ වැදගත් කරුණු',
    summaryLanguageHint: 'මුල් සටහන් කුමන භාෂාවකින් තිබුණද, අර්ථය ආරක්ෂා කරමින් කැමති භාෂාවකින් සාරාංශ ලබා ගන්න.',
    flashcardsTitle: 'AI ෆ්ලෑෂ් කාඩ්පත්',
    flashcardsSubtitle: 'ස්වයංක්‍රීයව ප්‍රශ්න-පිළිතුරු කාඩ්පත් සාදා පුද්ගලික එකතු වල සුරකින්න.',
    collectionsLabel: 'පුද්ගලික එකතු',
    allCards: 'සියලුම කාඩ්පත්',
    newCollection: 'නව එකතුවක්',
    generateFlashcards: 'ෆ්ලෑෂ් කාඩ්පත් සාදන්න',
    flipCardHint: 'පෙරළීමට කාඩ්පත ඔබන්න',
    stillLearning: 'පුහුණුව අවශ්‍යයි',
    mastered: 'දන්නවා',
    newCardLabel: 'නව',
    practiceAgain: 'නැවත පුහුණු වන්න',
    needPracticeOnly: 'පුහුණුව අවශ්‍ය කාඩ්පත්',
    shuffleDeck: 'මිශ්‍ර කරන්න',
    editCard: 'කාඩ්පත සංස්කරණය',
    saveChanges: 'වෙනස්කම් සුරකින්න',
    saveToCollection: 'එකතුවට සුරකින්න',
    savedNotice: 'සුරැකුණා',
    catDefinition: 'නිර්වචනය',
    catConcept: 'ප්‍රධාන සංකල්පය',
    catFact: 'වැදගත් කරුණ',
    catFormula: 'සූත්‍රය සහ පැහැදිලි කිරීම',
    catEvent: 'දිනය සහ සිදුවීම',
    practiceTitle: 'AI විභාග පුහුණු පද්ධතිය',
    practiceSubtitle: 'ඔබ උඩුගත කළ සටහන් මත පමණක් පදනම්ව විභාග මට්ටමේ ප්‍රශ්න පත්‍ර සාදන්න.',
    difficultyLabel: 'අපහසුතා මට්ටම',
    easy: 'පහසු',
    medium: 'මධ්‍යම',
    hard: 'අපහසු',
    questionTypesLabel: 'ප්‍රශ්න වර්ග',
    mcq: 'බහුවරණ',
    shortAnswer: 'කෙටි පිළිතුරු',
    structured: 'දීර්ඝ පිළිතුරු',
    longAnswer: 'දීර්ඝ පිළිතුරු',
    trueFalse: 'සත්‍ය / අසත්‍ය',
    fillBlank: 'හිස්තැන් පුරවන්න',
    generateQuiz: 'පුහුණු විභාගය සාදන්න',
    submitQuiz: 'පිළිතුරු යොමු කර ලකුණු බලන්න',
    beyondNotesWarning: 'උඩුගත කළ සටහන් වලින් ඔබ්බට තොරතුරු අවශ්‍ය වේ',
    mistakeExplanationLabel: 'වැරදි පැහැදිලි කිරීම',
    overallFeedbackLabel: 'පරීක්ෂක ප්‍රතිපෝෂණය',
    revisionRecommendedLabel: 'පුනරීක්ෂණය සඳහා නිර්දේශිත මාතෘකා',
    sourceNotesOnlyHint: 'සියලු ප්‍රශ්න ඔබගේ සටහන් මත පමණක් පදනම් වන අතර අමතර කරුණු ගොතා නොමැත.',
    assistantTitle: 'AI පුද්ගලික ගුරුවරයා',
    assistantSubtitle: 'ඔබේ සටහන් ගැන ප්‍රශ්න අසා සරල පැහැදිලි කිරීම්, පියවරෙන් පියවර මග පෙන්වීම්, උදාහරණ සහ භාෂා පරිවර්තන ලබා ගන්න.',
    askPlaceholder: 'මෙම සටහන් ගැන ඔබේ AI ගුරුවරයාගෙන් අසන්න...',
    send: 'අසන්න',
    tutorBalanced: 'සමබර',
    tutorSimple: 'සරල භාෂාවෙන්',
    tutorStepByStep: 'පියවරෙන් පියවර',
    tutorExamples: 'උදාහරණ සහිතව',
    translateToLabel: 'පරිවර්තනය:',
    newSessionLabel: 'නව සැසියක්',
    progressTitle: 'ස්මාර්ට් පුනරීක්ෂණ සහ ප්‍රගති පද්ධතිය',
    progressSubtitle: 'උඩුගත කළ සටහන්, සාරාංශ, ෆ්ලෑෂ් කාඩ්පත්, ප්‍රශ්නාවලි ලකුණු සහ පරතර පුනරීක්ෂණ කාලසටහන බලන්න.',
    needsRevision: 'පුනරීක්ෂණය අවශ්‍යයි',
    onTrack: 'හොඳ ප්‍රගතියක්',
    practiceTopic: 'දුර්වල මාතෘකාව පුහුණු වන්න',
    getRecommendations: 'නව අධ්‍යයන සැලැස්මක් ලබාගන්න',
    revisionScheduleTitle: 'පුද්ගලීකරණය කළ පුනරීක්ෂණ කාලසටහන',
    spacedRepetitionTitle: 'පරතර පුනරීක්ෂණ මතක් කිරීම්',
    dueNowLabel: 'දැන් පුනරීක්ෂණයට නියමිතයි',
    upcomingLabel: 'නියමිතයි',
    markReviewedLabel: 'පුනරීක්ෂණය කළා',
    nextStudySessionLabel: 'මීළඟ අධ්‍යයන සැසිය සඳහා නිර්දේශ',
    todayLabel: 'අද',
    tomorrowLabel: 'හෙට',
    laterLabel: 'ඉදිරි දින',
    navPlans: 'සැලසුම් සහ ගෙවීම්',
    plansTitle: 'දායකත්ව සැලසුම් සහ ගෙවීම්',
    plansSubtitle: 'නොමිලේ ආරම්භ කර, මාසික භාවිත සීමාවන් බලා ශ්‍රී ලංකා රුපියල් (LKR) වලින් Premium වෙත උසස් වන්න.',
    freePlanName: 'නොමිලේ සැලසුම',
    premiumMonthlyName: 'Premium මාසික සැලසුම',
    premiumYearlyName: 'Premium වාර්ෂික සැලසුම',
    currentPlanLabel: 'වත්මන් සැලසුම',
    upgradeToPremiumLabel: 'Premium වෙත උසස් වන්න',
    paymentPendingBanner: 'ඔබගේ ගෙවීම පරිපාලක තහවුරු කිරීම සඳහා බලාපොරොත්තු වේ.',
    paymentActivation24hNote: 'ගෙවීම තහවුරු කිරීමෙන් පසු පැය 24ක් ඇතුළත ඔබව අදාළ Premium සැලසුමට එක් කරනු ලැබේ.',
    submitPaymentLabel: 'තහවුරු කිරීම සඳහා ගෙවීම යොමු කරන්න',
    paymentHistoryTitle: 'ගෙවීම් සහ දායකත්ව ඉතිහාසය',
    notificationsTitle: 'දැනුම්දීම්',
    cancelRenewalLabel: 'ඉදිරි අලුත් කිරීම් අවලංගු කරන්න',
    adminPortalLabel: 'පරිපාලක ද්වාරය',
    dailyGoalTitle: 'දෛනික අධ්‍යයන ඉලක්කය',
    dailyGoalSubtitle: 'දිනපතා අධ්‍යයනය කිරීමට සැලසුම් කරන මිනිත්තු ගණන සකසා ඔබේ දෛනික ප්‍රගතිය නිරීක්ෂණය කරන්න.',
    dailyGoalTargetLabel: 'දෛනික සැලසුම් කළ ඉලක්කය',
    todayProgressLabel: 'අද දින අධ්‍යයන ප්‍රගතිය',
    goalAchievedLabel: 'දෛනික ඉලක්කය සම්පූර්ණයි',
    saveGoalLabel: 'ඉලක්කය සුරකින්න',
    logStudyTimeLabel: 'අධ්‍යයන මිනිත්තු එක් කරන්න',
    weeklyGoalChartTitle: 'දින 7 අධ්‍යයන ඉලක්ක දෘශ්‍යකරණය',
    streakLabel: 'අඛණ්ඩ දින',
  },
  ta: {
    appName: 'StudyMate AI',
    tagline: 'பன்மொழி AI கற்றல் தளம்',
    navLibrary: 'படிப்பு நூலகம்',
    navSummarizer: 'குறிப்பு சுருக்கி',
    navFlashcards: 'ஃப்ளாஷ் கார்டுகள்',
    navPractice: 'பயிற்சி வினாக்கள்',
    navAssistant: 'படிப்பு உதவியாளர்',
    navProgress: 'பயிற்சி & முன்னேற்றம்',
    signOut: 'வெளியேறு',
    uploadNote: 'குறிப்புகளை பதிவேற்றவும்',
    preferredLanguage: 'கற்றல் மொழி',
    welcomeBack: 'உங்கள் கற்றல் பணியிடம்',
    materialsTitle: 'பதிவேற்றிய குறிப்புகள் & ஆவணங்கள்',
    materialsSubtitle: 'PDF, Word, PowerPoint, படங்கள் அல்லது கையெழுத்து குறிப்புகளை பதிவேற்றவும்.',
    emptyLibraryTitle: 'உங்கள் படிப்பு நூலகத்தைத் தொடங்குங்கள்',
    emptyLibraryDesc: 'சுருக்கங்கள், ஃப்ளாஷ் கார்டுகள் மற்றும் வினாடி வினாக்களை உருவாக்க குறிப்புகளை பதிவேற்றவும்.',
    loadSampleNote: 'மாதிரி உயிரியல் குறிப்பை முயற்சிக்கவும்',
    uploadFileOrNotes: 'கோப்பை பதிவேற்றவும் அல்லது குறிப்புகளை ஒட்டவும்',
    supportedFormats: 'PDF, DOCX, PPTX, PNG, JPG, WEBP, TXT (அதிகபட்சம் 15 MB)',
    titleLabel: 'பாடத் தலைப்பு',
    subjectLabel: 'பாடம்',
    pasteNotesLabel: 'அல்லது உங்கள் குறிப்புகளை இங்கே ஒட்டவும்',
    handwrittenToggle: 'இது கையெழுத்து குறிப்புப் படம் (OCR மேம்படுத்து)',
    analyzeAndSave: 'பகுப்பாய்வு செய்து சேமிக்கவும்',
    analyzing: 'பகுப்பாய்வு செய்கிறது...',
    summarizerTitle: 'AI குறிப்பு சுருக்கி',
    summarizerSubtitle: 'நீண்ட பாடங்களை தெளிவான சுருக்கங்கள், முக்கிய புள்ளிகள் மற்றும் வரையறைகளாக மாற்றவும்.',
    shortLabel: 'சுருக்கம்',
    mediumLabel: 'நடுத்தரம்',
    detailedLabel: 'விரிவானது',
    generateSummary: 'சுருக்கத்தை உருவாக்கு',
    regenerateSummary: 'மீண்டும் உருவாக்கு',
    importantPoints: 'திருப்புதலுக்கான முக்கிய புள்ளிகள்',
    keyDefinitions: 'முக்கிய வரையறைகள்',
    documentStructure: 'ஆவண அமைப்பு',
    datesFormulasFacts: 'தேதிகள், சூத்திரங்கள் & முக்கிய உண்மைகள்',
    summaryLanguageHint: 'மூலக் குறிப்புகள் எந்த மொழியில் இருந்தாலும் பொருளைப் பாதுகாத்து விரும்பிய மொழியில் சுருக்கம் பெறலாம்.',
    flashcardsTitle: 'AI ஃப்ளாஷ் கார்டுகள்',
    flashcardsSubtitle: 'வினா-விடை கார்டுகளை உருவாக்கி தனிப்பட்ட தொகுப்புகளில் சேமிக்கவும்.',
    collectionsLabel: 'தனிப்பட்ட தொகுப்புகள்',
    allCards: 'அனைத்து கார்டுகளும்',
    newCollection: 'புதிய தொகுப்பு',
    generateFlashcards: 'கார்டுகளை உருவாக்கு',
    flipCardHint: 'திருப்ப கார்டை அழுத்தவும்',
    stillLearning: 'பயிற்சி தேவை',
    mastered: 'தெரியும்',
    newCardLabel: 'புதியது',
    practiceAgain: 'மீண்டும் பயிற்சி செய்',
    needPracticeOnly: 'பயிற்சி தேவையானவை',
    shuffleDeck: 'கலைத்து போடு',
    editCard: 'கார்டைத் திருத்து',
    saveChanges: 'மாற்றங்களைச் சேமி',
    saveToCollection: 'தொகுப்பில் சேமி',
    savedNotice: 'சேமிக்கப்பட்டது',
    catDefinition: 'வரையறை',
    catConcept: 'முக்கிய கருத்து',
    catFact: 'முக்கிய உண்மை',
    catFormula: 'சூத்திரம் & விளக்கம்',
    catEvent: 'தேதி & நிகழ்வு',
    practiceTitle: 'AI தேர்வுப் பயிற்சி அமைப்பு',
    practiceSubtitle: 'பதிவேற்றிய குறிப்புகளின் அடிப்படையில் மட்டுமே தேர்வு வினாத்தாள்களை உருவாக்கவும்.',
    difficultyLabel: 'கடின நிலை',
    easy: 'எளிது',
    medium: 'நடுத்தரம்',
    hard: 'கடினம்',
    questionTypesLabel: 'வினா வகைகள்',
    mcq: 'பல்தேர்வு',
    shortAnswer: 'குறுவிடை',
    structured: 'விரிவான விடை',
    longAnswer: 'விரிவான விடை',
    trueFalse: 'சரி / தவறு',
    fillBlank: 'கோடிட்ட இடத்தை நிரப்புக',
    generateQuiz: 'பயிற்சித் தேர்வை உருவாக்கு',
    submitQuiz: 'சமர்ப்பித்து மதிப்பெண் பெறுக',
    beyondNotesWarning: 'பதிவேற்றிய குறிப்புகளுக்கு அப்பாற்பட்ட தகவல் தேவை',
    mistakeExplanationLabel: 'தவறுக்கான விளக்கம்',
    overallFeedbackLabel: 'தேர்வாளர் கருத்து',
    revisionRecommendedLabel: 'திருப்புதலுக்கு பரிந்துரைக்கப்பட்ட தலைப்புகள்',
    sourceNotesOnlyHint: 'வினாக்கள் உங்கள் குறிப்புகளின் அடிப்படையில் மட்டுமே உருவாக்கப்படுகின்றன.',
    assistantTitle: 'AI தனிப்பட்ட ஆசிரியர்',
    assistantSubtitle: 'உங்கள் குறிப்புகள் பற்றி கேள்விகள் கேட்டு எளிய விளக்கங்கள், படிப்படியான வழிகாட்டல், உதாரணங்கள் மற்றும் மொழிபெயர்ப்பு பெறுங்கள்.',
    askPlaceholder: 'இந்தக் குறிப்புகள் பற்றி உங்கள் AI ஆசிரியரிடம் கேளுங்கள்...',
    send: 'கேள்',
    tutorBalanced: 'சமநிலை',
    tutorSimple: 'எளிய மொழி',
    tutorStepByStep: 'படிப்படியாக',
    tutorExamples: 'உதாரணங்களுடன்',
    translateToLabel: 'மொழிபெயர்:',
    newSessionLabel: 'புதிய அமர்வு',
    progressTitle: 'ஸ்மார்ட் திருப்புதல் & கற்றல் முன்னேற்றம்',
    progressSubtitle: 'பதிவேற்றிய குறிப்புகள், சுருக்கங்கள், ஃப்ளாஷ் கார்டுகள், மதிப்பெண்கள் மற்றும் திருப்புதல் அட்டவணையைக் கண்காணிக்கவும்.',
    needsRevision: 'திருப்புதல் தேவை',
    onTrack: 'நல்ல முன்னேற்றம்',
    practiceTopic: 'பலவீனமான தலைப்பைப் பயிற்சி செய்',
    getRecommendations: 'படிப்பு பரிந்துரைகளைப் பெறுக',
    revisionScheduleTitle: 'தனிப்பயனாக்கப்பட்ட திருப்புதல் அட்டவணை',
    spacedRepetitionTitle: 'இடைவெளித் திருப்புதல் நினைவூட்டல்கள்',
    dueNowLabel: 'இப்போது திருப்புதல் தேவை',
    upcomingLabel: 'திட்டமிடப்பட்டது',
    markReviewedLabel: 'படித்ததாகக் குறி',
    nextStudySessionLabel: 'அடுத்த படிப்பு அமர்வுத் திட்டம்',
    todayLabel: 'இன்று',
    tomorrowLabel: 'நாளை',
    laterLabel: 'வரவிருக்கும் நாட்கள்',
    navPlans: 'திட்டங்கள் & கட்டணம்',
    plansTitle: 'சந்தா திட்டங்கள் மற்றும் கட்டணம்',
    plansSubtitle: 'இலவசமாகத் தொடங்கி, மாதாந்திர பயன்பாட்டு வரம்புகளைக் கண்காணித்து இலங்கை ரூபாயில் (LKR) Premium க்கு மேம்படுத்தவும்.',
    freePlanName: 'இலவச திட்டம்',
    premiumMonthlyName: 'Premium மாதாந்திர திட்டம்',
    premiumYearlyName: 'Premium வருடாந்திர திட்டம்',
    currentPlanLabel: 'தற்போதைய திட்டம்',
    upgradeToPremiumLabel: 'Premium க்கு மேம்படுத்து',
    paymentPendingBanner: 'உங்கள் கட்டணம் நிர்வாகி சரிபார்ப்பிற்காக காத்திருக்கிறது.',
    paymentActivation24hNote: 'கட்டணம் உறுதி செய்யப்பட்ட 24 மணி நேரத்திற்குள் நீங்கள் தொடர்புடைய Premium திட்டத்தில் சேர்க்கப்படுவீர்கள்.',
    submitPaymentLabel: 'சரிபார்ப்பிற்காக கட்டணத்தை சமர்ப்பிக்கவும்',
    paymentHistoryTitle: 'கட்டண மற்றும் சந்தா வரலாறு',
    notificationsTitle: 'அறிவிப்புகள்',
    cancelRenewalLabel: 'எதிர்கால புதுப்பிப்பை ரத்துசெய்',
    adminPortalLabel: 'நிர்வாகி தளம்',
    dailyGoalTitle: 'தினசரி படிப்பு இலக்கு',
    dailyGoalSubtitle: 'தினமும் எத்தனை நிமிடங்கள் படிக்கத் திட்டமிடுகிறீர்கள் என்பதை அமைத்து முன்னேற்றத்தைக் கண்காணிக்கவும்.',
    dailyGoalTargetLabel: 'தினசரி திட்டமிட்ட இலக்கு',
    todayProgressLabel: 'இன்றைய படிப்பு முன்னேற்றம்',
    goalAchievedLabel: 'தினசரி இலக்கு நிறைவடைந்தது',
    saveGoalLabel: 'இலக்கைச் சேமி',
    logStudyTimeLabel: 'படிப்பு நிமிடங்களைச் சேர்',
    weeklyGoalChartTitle: '7-நாள் படிப்பு இலக்கு வரைபடம்',
    streakLabel: 'தொடர் நாட்கள்',
  },
};
