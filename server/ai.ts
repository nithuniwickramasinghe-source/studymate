import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';
import type {
  DateFormulaFact,
  DifficultyLevel,
  DocumentSectionItem,
  KeyDefinition,
  QuestionType,
  QuizEvaluationItem,
  QuizQuestion,
  StudyLanguage,
  StudyRecommendation,
  SummaryLength,
  TopicProgressItem,
  TutorMode,
} from '../src/types.ts';

let aiClient: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI {
  if (!aiClient) {
    aiClient = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return aiClient;
}

const MODEL_NAME = 'gemini-4-hydrogen';

const LANGUAGE_LABELS: Record<StudyLanguage, { english: string; native: string }> = {
  en: { english: 'English', native: 'English' },
  si: { english: 'Sinhala', native: 'සිංහල' },
  ta: { english: 'Tamil', native: 'தமிழ்' },
};

function languageDirective(language: StudyLanguage): string {
  const info = LANGUAGE_LABELS[language];
  return `CRITICAL LANGUAGE & TERMINOLOGY REQUIREMENT:
- Regardless of the original language of the uploaded notes (English, Sinhala, Tamil, or mixed), write ALL output text, headings, explanations, definitions, dates/formulas/facts labels, and revision points naturally and accurately in ${info.english} (${info.native}).
- Preserve the exact original academic meaning without distortion or unsupported additions.
- Preserve subject-specific terminology: keep standard scientific symbols, equations, proper nouns, and technical terms intact (when translating technical terms into Sinhala or Tamil, include the original technical term in parentheses if helpful for exam clarity).`;
}

function assertApiKey(): void {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
}

export async function analyzeDocumentContent(params: {
  fileBuffer?: Buffer;
  mimeType?: string;
  rawText?: string;
  fallbackTitle: string;
  language: StudyLanguage;
  isHandwritten?: boolean;
}): Promise<{
  suggestedTitle: string;
  suggestedSubject: string;
  primaryTopic: string;
  extractedText: string;
  topics: string[];
  structure: DocumentSectionItem[];
}> {
  assertApiKey();

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

  if (params.fileBuffer && params.mimeType) {
    parts.push({
      inlineData: {
        mimeType: params.mimeType,
        data: params.fileBuffer.toString('base64'),
      },
    });
    parts.push({
      text: `${languageDirective(params.language)}
Analyze this uploaded ${params.isHandwritten ? 'handwritten study note image' : 'study document'}.
1. Transcribe ALL readable text, headings, formulas, dates, diagram labels, and bullet points faithfully into clean structured text preserving original meaning and terminology.
2. Identify the academic subject (e.g., Biology, Physics, History, Economics, Computer Science), a concise study title (or refine "${params.fallbackTitle}"), and the overarching primary topic.
3. Understand the document structure: break the document down into its logical sections/chapters with a brief 1-sentence focus for each section.
4. Extract 3 to 6 distinct sub-topics covered in this material.`,
    });
  } else {
    const trimmed = (params.rawText ?? '').slice(0, 45000);
    parts.push({
      text: `${languageDirective(params.language)}
Analyze the following student study material and extract:
1. A clean concise title (or refine "${params.fallbackTitle}").
2. The academic subject name (e.g., Biology, Computer Science, History, Physics, Economics).
3. The overarching primary topic of the notes.
4. The document structure: list the logical sections or flow of ideas in the notes with a 1-sentence takeaway for each section.
5. 3 to 6 core sub-topics covered.
6. Keep extractedText as a clean, well-formatted transcript preserving original meaning and terminology.

Study Material:
${trimmed}`,
    });
  }

  const response = await getAiClient().models.generateContent({
    model: MODEL_NAME,
    contents: { parts },
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          suggestedTitle: { type: Type.STRING },
          suggestedSubject: { type: Type.STRING },
          primaryTopic: { type: Type.STRING },
          extractedText: { type: Type.STRING },
          topics: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          structure: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                section: { type: Type.STRING },
                keyTakeaway: { type: Type.STRING },
              },
              required: ['section', 'keyTakeaway'],
            },
          },
        },
        required: [
          'suggestedTitle',
          'suggestedSubject',
          'primaryTopic',
          'extractedText',
          'topics',
          'structure',
        ],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as {
    suggestedTitle?: string;
    suggestedSubject?: string;
    primaryTopic?: string;
    extractedText?: string;
    topics?: string[];
    structure?: DocumentSectionItem[];
  };

  return {
    suggestedTitle: parsed.suggestedTitle?.trim() || params.fallbackTitle,
    suggestedSubject: parsed.suggestedSubject?.trim() || 'General Studies',
    primaryTopic: parsed.primaryTopic?.trim() || parsed.topics?.[0] || params.fallbackTitle,
    extractedText: params.rawText?.trim() ? params.rawText.trim() : parsed.extractedText?.trim() || '',
    topics:
      Array.isArray(parsed.topics) && parsed.topics.length > 0
        ? parsed.topics.slice(0, 6)
        : ['Core Concepts'],
    structure: Array.isArray(parsed.structure) ? parsed.structure.slice(0, 10) : [],
  };
}

export async function generateMaterialSummary(params: {
  title: string;
  subject?: string;
  primaryTopic?: string;
  extractedText: string;
  fileBuffer?: Buffer;
  mimeType?: string;
  language: StudyLanguage;
  lengthMode: SummaryLength;
}): Promise<{
  identifiedSubject: string;
  identifiedTopic: string;
  structureOutline: DocumentSectionItem[];
  summaryText: string;
  importantPoints: string[];
  definitions: KeyDefinition[];
  datesFormulasFacts: DateFormulaFact[];
}> {
  assertApiKey();

  const lengthGuidance: Record<SummaryLength, string> = {
    short:
      'SHORT summary mode: Write 1 crisp, easy-to-understand overview paragraph (90-140 words), 2-4 high-level structure sections, 4-5 revision key points, 3-5 essential definitions, and up to 4 most critical dates/formulas/facts.',
    medium:
      'MEDIUM summary mode: Write 2-4 clear, easy-to-understand paragraphs (220-340 words), 3-6 logical structure sections, 6-8 revision key points, 5-8 important definitions, and 4-8 important dates/formulas/facts.',
    detailed:
      'DETAILED summary mode: Write a thorough, easy-to-understand multi-section study guide (450-750 words) explaining concepts, cause-and-effect, and examples clearly, 4-8 logical structure sections, 9-14 revision key points, 8-12 important definitions, and all key dates, formulas, equations, and essential facts found in the notes.',
  };

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
  if (params.fileBuffer && params.mimeType) {
    parts.push({
      inlineData: {
        mimeType: params.mimeType,
        data: params.fileBuffer.toString('base64'),
      },
    });
  }

  parts.push({
    text: `${languageDirective(params.language)}

You are an expert academic tutor helping a student study from their uploaded notes titled "${params.title}"${
      params.subject ? ` (Subject hint: ${params.subject})` : ''
    }${params.primaryTopic ? ` (Topic hint: ${params.primaryTopic})` : ''}.

Perform all of these steps carefully:
1. Identify the Subject and Primary Topic clearly in ${LANGUAGE_LABELS[params.language].english}.
2. Understand the Document Structure: map out the ordered sections/flow of the document and the main takeaway of each section.
3. Extract the most important information and create an easy-to-understand summary in plain, student-friendly prose while preserving the original meaning and subject-specific terminology.
4. Highlight Important Definitions: extract key terms and clear definitions. If translating a technical term into Sinhala or Tamil, provide the original technical term in "originalTerm" (or omit if already in that language).
5. Identify Important Dates, Formulas, and Essential Facts: classify each item accurately as "date" (historical dates, timelines, eras), "formula" (mathematical/scientific equations, laws, expressions), or "fact" (critical numbers, constants, laws, rules, or core empirical facts present in the material). Only include items genuinely supported by the material.
6. Generate a clear, scannable list of Key Points for Revision.

Length requirement:
${lengthGuidance[params.lengthMode]}

Source Study Material:
${params.extractedText.slice(0, 45000)}`,
  });

  const response = await getAiClient().models.generateContent({
    model: MODEL_NAME,
    contents: { parts },
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          identifiedSubject: { type: Type.STRING },
          identifiedTopic: { type: Type.STRING },
          structureOutline: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                section: { type: Type.STRING },
                keyTakeaway: { type: Type.STRING },
              },
              required: ['section', 'keyTakeaway'],
            },
          },
          summaryText: {
            type: Type.STRING,
            description: 'Easy-to-understand study summary with clear paragraphs.',
          },
          importantPoints: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Key points for exam revision.',
          },
          definitions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                term: { type: Type.STRING },
                definition: { type: Type.STRING },
                originalTerm: { type: Type.STRING },
              },
              required: ['term', 'definition'],
            },
          },
          datesFormulasFacts: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                category: { type: Type.STRING },
                label: { type: Type.STRING },
                detail: { type: Type.STRING },
              },
              required: ['category', 'label', 'detail'],
            },
          },
        },
        required: [
          'identifiedSubject',
          'identifiedTopic',
          'structureOutline',
          'summaryText',
          'importantPoints',
          'definitions',
          'datesFormulasFacts',
        ],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as {
    identifiedSubject?: string;
    identifiedTopic?: string;
    structureOutline?: DocumentSectionItem[];
    summaryText?: string;
    importantPoints?: string[];
    definitions?: KeyDefinition[];
    datesFormulasFacts?: Array<{ category?: string; label?: string; detail?: string }>;
  };

  const normalizedFacts: DateFormulaFact[] = (parsed.datesFormulasFacts ?? [])
    .filter((item) => item.label && item.detail)
    .map((item) => {
      const cat = item.category?.toLowerCase();
      const category: 'date' | 'formula' | 'fact' =
        cat === 'date' ? 'date' : cat === 'formula' ? 'formula' : 'fact';
      return {
        category,
        label: item.label!.trim(),
        detail: item.detail!.trim(),
      };
    });

  return {
    identifiedSubject: parsed.identifiedSubject?.trim() || params.subject || 'General Studies',
    identifiedTopic: parsed.identifiedTopic?.trim() || params.primaryTopic || params.title,
    structureOutline: Array.isArray(parsed.structureOutline) ? parsed.structureOutline : [],
    summaryText: parsed.summaryText?.trim() || '',
    importantPoints: Array.isArray(parsed.importantPoints) ? parsed.importantPoints : [],
    definitions: Array.isArray(parsed.definitions) ? parsed.definitions : [],
    datesFormulasFacts: normalizedFacts,
  };
}

export async function generateFlashcardsFromMaterial(params: {
  title: string;
  extractedText: string;
  topics: string[];
  language: StudyLanguage;
  count: number;
  fileBuffer?: Buffer;
  mimeType?: string;
}): Promise<
  Array<{
    question: string;
    answer: string;
    topic: string;
    cardType: 'definition' | 'concept' | 'fact' | 'formula' | 'event';
  }>
> {
  assertApiKey();

  const cardCount = Math.min(Math.max(params.count, 4), 16);

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
  if (params.fileBuffer && params.mimeType) {
    parts.push({
      inlineData: {
        mimeType: params.mimeType,
        data: params.fileBuffer.toString('base64'),
      },
    });
  }

  parts.push({
    text: `${languageDirective(params.language)}
Create ${cardCount} high-yield active-recall flashcards from the study material titled "${params.title}".

Each flashcard MUST have:
- Front ("question"): a clear, focused question or prompt.
- Back ("answer"): a concise, accurate, easy-to-remember answer.
- "cardType": classify each card strictly as one of:
  1. "definition" — important definitions (Front asks what a key term means; Back gives the definition and preserves original technical terminology).
  2. "concept" — questions about key concepts, mechanisms, or cause-and-effect relationships.
  3. "fact" — important facts, rules, or core details.
  4. "formula" — formulas/equations and clear explanations of what each symbol/term means (if formulas exist in the material).
  5. "event" — important dates, timelines, and events (if dates/events exist in the material).
- "topic": assign the most relevant topic from: ${params.topics.join(', ') || 'General'}.

Aim for a balanced mix across all categories that naturally appear in the source material.

Study Material:
${params.extractedText.slice(0, 45000)}`,
  });

  const response = await getAiClient().models.generateContent({
    model: MODEL_NAME,
    contents: { parts },
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          flashcards: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                question: { type: Type.STRING },
                answer: { type: Type.STRING },
                topic: { type: Type.STRING },
                cardType: { type: Type.STRING },
              },
              required: ['question', 'answer', 'topic', 'cardType'],
            },
          },
        },
        required: ['flashcards'],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as {
    flashcards?: Array<{
      question: string;
      answer: string;
      topic: string;
      cardType?: string;
    }>;
  };

  const validTypes = new Set(['definition', 'concept', 'fact', 'formula', 'event']);
  return (parsed.flashcards ?? []).map((card) => {
    const rawType = (card.cardType || 'concept').toLowerCase();
    const cardType = (validTypes.has(rawType) ? rawType : 'concept') as
      | 'definition'
      | 'concept'
      | 'fact'
      | 'formula'
      | 'event';
    return {
      question: card.question,
      answer: card.answer,
      topic: card.topic || params.topics[0] || 'General',
      cardType,
    };
  });
}

export async function generatePracticeQuiz(params: {
  subject: string;
  notes: Array<{ title: string; extractedText: string; topics: string[] }>;
  language: StudyLanguage;
  difficulty: DifficultyLevel;
  questionTypes: QuestionType[];
  count: number;
  focusTopic?: string;
  fileBuffer?: Buffer;
  mimeType?: string;
}): Promise<QuizQuestion[]> {
  assertApiKey();

  const totalCount = Math.min(Math.max(params.count, 1), 15);
  const allowedTypes: QuestionType[] =
    params.questionTypes.length > 0
      ? params.questionTypes
      : ['mcq', 'short', 'long', 'true_false', 'fill_blank'];

  const difficultyGuide: Record<DifficultyLevel, string> = {
    easy: 'EASY difficulty: focus on foundational recall, core definitions, key terms, and direct facts explicitly stated in the notes.',
    medium: 'MEDIUM difficulty: focus on conceptual understanding, comparisons, mechanisms, and exam application based strictly on the notes.',
    hard: 'HARD difficulty: focus on deep synthesis, multi-step reasoning, edge cases, and formal examination-style analysis grounded strictly in the notes.',
  };

  const allTopics = Array.from(
    new Set(params.notes.flatMap((n) => n.topics).filter(Boolean))
  );

  const focusInstruction = params.focusTopic
    ? `Focus strictly on the topic "${params.focusTopic}". If the uploaded notes do not contain enough material to fully cover "${params.focusTopic}" without outside knowledge, clearly flag those questions with "beyondUploadedNotes": true and explain what is missing in "noteGroundingNote".`
    : `Distribute questions across the material topics: ${allTopics.join(', ') || 'Core Concepts'}.`;

  const combinedNotes = params.notes
    .map(
      (n, idx) =>
        `=== UPLOADED NOTE ${idx + 1}: "${n.title}" ===\n${n.extractedText.slice(0, 20000)}`
    )
    .join('\n\n')
    .slice(0, 45000);

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
  if (params.fileBuffer && params.mimeType) {
    parts.push({
      inlineData: {
        mimeType: params.mimeType,
        data: params.fileBuffer.toString('base64'),
      },
    });
  }

  parts.push({
    text: `${languageDirective(params.language)}

You are an examination paper setter creating an exam-style practice test for the subject "${params.subject}" using ONLY the student's uploaded notes below.

STRICT FACTUAL GROUNDING RULES:
1. Generate ${totalCount} examination-style questions using ONLY information explicitly supported by the uploaded notes.
2. NEVER invent, guess, or fabricate facts, dates, formulas, or claims that are not in the uploaded notes.
3. For every question, set "sourceNoteTitle" to the title of the uploaded note supporting it.
4. If the requested topic, difficulty, or question count pushes a question to require background facts or details NOT present in the uploaded notes:
   - Set "beyondUploadedNotes": true.
   - In "noteGroundingNote", explicitly state what information beyond the uploaded material is required to answer fully (in ${LANGUAGE_LABELS[params.language].english}).
   - Still NEVER invent false facts; clearly note the gap in both "noteGroundingNote" and "explanation".
   - If the question is 100% answerable from the uploaded notes alone, set "beyondUploadedNotes": false and "noteGroundingNote": "".

${difficultyGuide[params.difficulty]}
${focusInstruction}

Include ONLY these question types (distribute evenly across the requested types): ${allowedTypes.join(', ')}.
Type rules:
- "mcq": Provide exactly 4 distinct options in "options", and "correctAnswer" must match one of the 4 options verbatim.
- "true_false": Provide exactly 2 options in "options" representing True and False in ${LANGUAGE_LABELS[params.language].english}, and "correctAnswer" must match one of those two options verbatim.
- "fill_blank": Write a clear examination statement with a blank written as "________", set "options" to [], set "correctAnswer" to the exact missing word or short phrase from the notes, and explain it in "explanation".
- "short": Write a concise examination short-answer question (1–3 sentence expectation), set "options" to [], and provide a crisp marking-scheme model answer in "correctAnswer".
- "long": Write an extended, structured examination question (multi-point or analytical answer expected), set "options" to [], and provide a comprehensive marking-scheme model answer in "correctAnswer".

Student Uploaded Notes:
${combinedNotes}`,
  });

  const response = await getAiClient().models.generateContent({
    model: MODEL_NAME,
    contents: { parts },
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          questions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                type: { type: Type.STRING },
                topic: { type: Type.STRING },
                question: { type: Type.STRING },
                options: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                correctAnswer: { type: Type.STRING },
                explanation: { type: Type.STRING },
                beyondUploadedNotes: { type: Type.BOOLEAN },
                noteGroundingNote: { type: Type.STRING },
                sourceNoteTitle: { type: Type.STRING },
              },
              required: [
                'id',
                'type',
                'topic',
                'question',
                'options',
                'correctAnswer',
                'explanation',
                'beyondUploadedNotes',
                'noteGroundingNote',
                'sourceNoteTitle',
              ],
            },
          },
        },
        required: ['questions'],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as {
    questions?: QuizQuestion[];
  };

  const validTypes = new Set<QuestionType>([
    'mcq',
    'short',
    'long',
    'structured',
    'true_false',
    'fill_blank',
  ]);
  const fallbackNoteTitle = params.notes[0]?.title || params.subject;

  return (parsed.questions ?? []).map((q, index) => {
    const rawType = (q.type || 'short').toLowerCase() as QuestionType;
    const normalizedType: QuestionType =
      rawType === 'structured' ? 'long' : validTypes.has(rawType) ? rawType : 'short';
    return {
      id: q.id || `q_${index + 1}`,
      type: normalizedType,
      topic: q.topic || params.focusTopic || allTopics[0] || 'General',
      question: q.question,
      options:
        normalizedType === 'mcq' || normalizedType === 'true_false' ? (q.options ?? []) : [],
      correctAnswer: q.correctAnswer,
      explanation: q.explanation,
      beyondUploadedNotes: Boolean(q.beyondUploadedNotes),
      noteGroundingNote: q.noteGroundingNote?.trim() || '',
      sourceNoteTitle: q.sourceNoteTitle?.trim() || fallbackNoteTitle,
    };
  });
}

export async function gradeQuizSubmission(params: {
  questions: QuizQuestion[];
  userAnswers: Record<string, string>;
  language: StudyLanguage;
  notesContext?: string;
}): Promise<{
  evaluation: Record<string, QuizEvaluationItem>;
  scorePercent: number;
  overallFeedback: string;
  revisionTopics: string[];
}> {
  const evaluation: Record<string, QuizEvaluationItem> = {};
  const aiReviewItems: Array<{
    id: string;
    type: QuestionType;
    topic: string;
    question: string;
    expectedAnswer: string;
    studentAnswer: string;
    explanation: string;
    objectiveScore?: number;
  }> = [];

  for (const q of params.questions) {
    const studentAnswer = (params.userAnswers[q.id] ?? '').trim();
    if (q.type === 'mcq' || q.type === 'true_false') {
      const isCorrect =
        studentAnswer.toLowerCase() === q.correctAnswer.trim().toLowerCase();
      evaluation[q.id] = {
        isCorrect,
        score: isCorrect ? 1 : 0,
        feedback: q.explanation,
        mistakeExplanation: isCorrect ? '' : q.explanation,
      };
      if (!isCorrect) {
        aiReviewItems.push({
          id: q.id,
          type: q.type,
          topic: q.topic,
          question: q.question,
          expectedAnswer: q.correctAnswer,
          studentAnswer: studentAnswer || '(No answer provided)',
          explanation: q.explanation,
          objectiveScore: 0,
        });
      }
    } else if (q.type === 'fill_blank') {
      const normalizedStudent = studentAnswer.toLowerCase().replace(/\s+/g, ' ');
      const normalizedExpected = q.correctAnswer.trim().toLowerCase().replace(/\s+/g, ' ');
      if (normalizedStudent && normalizedStudent === normalizedExpected) {
        evaluation[q.id] = {
          isCorrect: true,
          score: 1,
          feedback: q.explanation,
          mistakeExplanation: '',
        };
      } else {
        aiReviewItems.push({
          id: q.id,
          type: q.type,
          topic: q.topic,
          question: q.question,
          expectedAnswer: q.correctAnswer,
          studentAnswer: studentAnswer || '(No answer provided)',
          explanation: q.explanation,
        });
      }
    } else {
      aiReviewItems.push({
        id: q.id,
        type: q.type,
        topic: q.topic,
        question: q.question,
        expectedAnswer: q.correctAnswer,
        studentAnswer: studentAnswer || '(No answer provided)',
        explanation: q.explanation,
      });
    }
  }

  let overallFeedback = '';

  if (aiReviewItems.length > 0 || params.questions.length > 0) {
    assertApiKey();
    const notesExcerpt = params.notesContext ? params.notesContext.slice(0, 22000) : '';
    const response = await getAiClient().models.generateContent({
      model: MODEL_NAME,
      contents: `${languageDirective(params.language)}
You are an encouraging academic examiner grading a student's practice test strictly against their uploaded notes.

Tasks:
1. For each item in "itemsToReview":
   - If "objectiveScore" is already 0 (incorrect MCQ or True/False), keep score = 0 and isCorrect = false, and write a clear "mistakeExplanation" explaining specifically why the student's chosen answer is wrong compared to the uploaded notes and why the correct answer is right.
   - For "fill_blank", "short", "long", or "structured": grade fairly against the expected answer and uploaded notes. Give score = 1 if fully correct (including valid equivalent wording in fill-in-the-blank), 0.5 if partially correct, or 0 if incorrect/missing. Set isCorrect = true when score >= 0.6.
   - Provide concise "feedback" and a clear "mistakeExplanation" (if score < 1, explain specifically what mistake was made or what key point from the notes was missing; if score === 1, keep mistakeExplanation empty "").
2. Write "overallFeedback" (2-4 encouraging sentences summarizing strengths, key mistake patterns, and next steps based on the student's performance).

${notesExcerpt ? `Uploaded Notes Reference (ground all explanations ONLY in this content):\n${notesExcerpt}\n\n` : ''}All Test Topics & Current Objective Results:
${JSON.stringify(
  params.questions.map((q) => ({
    id: q.id,
    topic: q.topic,
    type: q.type,
    objectiveResult: evaluation[q.id]?.isCorrect ?? null,
  }))
)}

Items to review/grade:
${JSON.stringify(aiReviewItems)}`,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            results: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  isCorrect: { type: Type.BOOLEAN },
                  score: { type: Type.NUMBER },
                  feedback: { type: Type.STRING },
                  mistakeExplanation: { type: Type.STRING },
                },
                required: ['id', 'isCorrect', 'score', 'feedback', 'mistakeExplanation'],
              },
            },
            overallFeedback: { type: Type.STRING },
          },
          required: ['results', 'overallFeedback'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      results?: Array<{
        id: string;
        isCorrect: boolean;
        score: number;
        feedback: string;
        mistakeExplanation?: string;
      }>;
      overallFeedback?: string;
    };

    for (const item of parsed.results ?? []) {
      const existingEval = evaluation[item.id];
      const clampedScore =
        existingEval !== undefined && existingEval.score === 0
          ? 0
          : Math.max(0, Math.min(1, Number(item.score) || 0));
      evaluation[item.id] = {
        isCorrect:
          existingEval !== undefined && existingEval.score === 0
            ? false
            : Boolean(item.isCorrect),
        score: clampedScore,
        feedback: item.feedback || existingEval?.feedback || '',
        mistakeExplanation: item.mistakeExplanation?.trim() || existingEval?.mistakeExplanation || '',
      };
    }
    overallFeedback = parsed.overallFeedback?.trim() || '';
  }

  for (const q of params.questions) {
    if (!evaluation[q.id]) {
      evaluation[q.id] = {
        isCorrect: false,
        score: 0,
        feedback: q.explanation,
        mistakeExplanation: q.explanation,
      };
    }
  }

  const totalScore = params.questions.reduce((sum, q) => sum + (evaluation[q.id]?.score ?? 0), 0);
  const scorePercent =
    params.questions.length > 0 ? Math.round((totalScore / params.questions.length) * 100) : 0;

  // Compute topics that need revision ordered from lowest accuracy to highest
  const topicScores = new Map<string, { total: number; earned: number }>();
  for (const q of params.questions) {
    const topic = (q.topic || 'General').trim();
    const bucket = topicScores.get(topic) ?? { total: 0, earned: 0 };
    bucket.total += 1;
    bucket.earned += evaluation[q.id]?.score ?? 0;
    topicScores.set(topic, bucket);
  }

  const revisionTopics = Array.from(topicScores.entries())
    .map(([topic, stats]) => ({
      topic,
      ratio: stats.total > 0 ? stats.earned / stats.total : 1,
    }))
    .filter((item) => item.ratio < 0.8)
    .sort((a, b) => a.ratio - b.ratio)
    .map((item) => item.topic);

  return { evaluation, scorePercent, overallFeedback, revisionTopics };
}

export async function askStudyAssistant(params: {
  title: string;
  subject?: string;
  extractedText: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  question: string;
  language: StudyLanguage;
  tutorMode?: TutorMode;
  tier?: 'FREE' | 'PREMIUM';
  fileBuffer?: Buffer;
  mimeType?: string;
}): Promise<string> {
  assertApiKey();

  const modeGuidance: Record<TutorMode, string> = {
    balanced:
      'Explain clearly in simple language, break down complex ideas step by step, and include at least one helpful concrete example.',
    simple:
      'Focus on ultra-simple, beginner-friendly language using everyday analogies so any student can grasp the difficult concept effortlessly.',
    step_by_step:
      'Use a clear numbered step-by-step walkthrough (Step 1, Step 2, Step 3...) showing the logical flow or calculation clearly from start to finish.',
    example:
      'Teach primarily through 2-3 clear, worked or real-world examples tied directly to the student’s uploaded notes.',
  };

  const activeMode = params.tutorMode ?? 'balanced';
  const tierInstruction =
    params.tier === 'PREMIUM'
      ? 'Membership Tier: PREMIUM — provide comprehensive, detailed explanations, deeper worked examples, and quick exam tips grounded in the notes.'
      : 'Membership Tier: FREE — keep explanations concise, clear, and focused on the core question.';

  const contextParts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
  if (params.fileBuffer && params.mimeType) {
    contextParts.push({
      inlineData: {
        mimeType: params.mimeType,
        data: params.fileBuffer.toString('base64'),
      },
    });
  }
  contextParts.push({
    text: `Here is the student's uploaded study document ("${params.title}"${
      params.subject ? `, Subject: ${params.subject}` : ''
    }) for our study session. Base all answers on this material:\n\n${params.extractedText.slice(0, 40000)}`,
  });

  const conversationTurns: Array<{
    role: 'user' | 'model';
    parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }>;
  }> = [
    { role: 'user', parts: contextParts },
    {
      role: 'model',
      parts: [
        {
          text: `I have read your uploaded notes "${params.title}". Ask me anything and I will answer in ${LANGUAGE_LABELS[params.language].english} using your notes.`,
        },
      ],
    },
  ];

  for (const msg of params.history.slice(-16)) {
    conversationTurns.push({
      role: msg.role === 'user' ? 'user' : 'model',
      parts: [{ text: msg.content }],
    });
  }

  conversationTurns.push({
    role: 'user',
    parts: [{ text: params.question }],
  });

  const response = await getAiClient().models.generateContent({
    model: MODEL_NAME,
    contents: conversationTurns,
    config: {
      systemInstruction: `You are StudyMate AI, a warm, encouraging personal academic tutor.
${languageDirective(params.language)}
Tutoring Style: ${modeGuidance[activeMode]}
${tierInstruction}

Rules:
1. Answer questions using ONLY facts and concepts from the student's uploaded document above, remembering everything discussed earlier in this study session.
2. If the student asks something not covered in their uploaded notes, explicitly point out that it is beyond their uploaded notes before offering brief general context or guiding them back. Never fabricate facts as coming from their notes.
3. Explain difficult topics in simple, approachable language, use clear step-by-step explanations when helpful, and include concrete examples.
4. Keep formatting clean with short paragraphs, numbered steps, or bullet points.
5. If the student asks to translate or re-explain an earlier answer from this session in English, Sinhala, or Tamil, seamlessly do so using the requested language.`,
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    },
  });

  return (response.text ?? '').trim();
}

export async function translateTutorExplanation(params: {
  text: string;
  targetLanguage: StudyLanguage;
  subject?: string;
}): Promise<string> {
  assertApiKey();

  const response = await getAiClient().models.generateContent({
    model: MODEL_NAME,
    contents: `${languageDirective(params.targetLanguage)}

Translate the following AI tutor explanation accurately into ${LANGUAGE_LABELS[params.targetLanguage].english} (${LANGUAGE_LABELS[params.targetLanguage].native})${
      params.subject ? ` for the subject ${params.subject}` : ''
    }.
- Preserve the exact academic meaning, step numbering, bullet structure, formulas, and examples.
- Preserve technical subject terminology cleanly (include original English technical terms in parentheses when translating into Sinhala or Tamil if helpful for clarity).

Explanation to translate:
${params.text.slice(0, 12000)}`,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    },
  });

  return (response.text ?? '').trim();
}

export async function generateStudyRecommendations(params: {
  weakTopics: TopicProgressItem[];
  recentTopics: string[];
  dueMaterials?: Array<{
    title: string;
    subject: string;
    primaryTopic: string;
    dueCardsCount: number;
    needPracticeCardsCount: number;
    intervalDays: number;
    isDueNow: boolean;
  }>;
  studyStats?: {
    totalMaterials: number;
    completedSummaries: number;
    studiedFlashcards: number;
    totalFlashcards: number;
    questionsAnswered: number;
    averageScorePercent: number;
  };
  language: StudyLanguage;
}): Promise<StudyRecommendation[]> {
  const dueMaterials = params.dueMaterials ?? [];
  if (
    params.weakTopics.length === 0 &&
    params.recentTopics.length === 0 &&
    dueMaterials.length === 0
  ) {
    return [];
  }

  assertApiKey();

  const response = await getAiClient().models.generateContent({
    model: MODEL_NAME,
    contents: `${languageDirective(params.language)}
Based on this student's learning progress and spaced repetition status, recommend 3 concrete actions for their next study session.
Study overview: ${JSON.stringify(params.studyStats ?? {})}
Weak topics (lowest quiz accuracy): ${JSON.stringify(
      params.weakTopics.map((t) => ({
        topic: t.topic,
        accuracyPercent: t.accuracyPercent,
        attempts: t.attempts,
      }))
    )}
Spaced repetition materials due or scheduled: ${JSON.stringify(dueMaterials.slice(0, 8))}
Available material topics: ${JSON.stringify(params.recentTopics.slice(0, 12))}

Prioritize due spaced-repetition materials, flashcards needing practice, and low-accuracy topics. Give practical, encouraging next-session steps (e.g., review summary key points, clear due flashcards, or run a targeted practice test).`,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          recommendations: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                topic: { type: Type.STRING },
                reason: { type: Type.STRING },
                suggestedAction: { type: Type.STRING },
                priority: { type: Type.STRING },
              },
              required: ['topic', 'reason', 'suggestedAction', 'priority'],
            },
          },
        },
        required: ['recommendations'],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as {
    recommendations?: StudyRecommendation[];
  };

  return (parsed.recommendations ?? []).slice(0, 3).map((rec) => ({
    topic: rec.topic,
    reason: rec.reason,
    suggestedAction: rec.suggestedAction,
    priority: rec.priority === 'high' || rec.priority === 'medium' || rec.priority === 'low' ? rec.priority : 'medium',
  }));
}
