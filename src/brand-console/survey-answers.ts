export type SurveyQuestionType = "single_choice" | "multiple_choice" | "text_input" | "rating";

export interface SurveyQuestionContent {
  id: string;
  prompt: string;
  required: boolean;
  options: string[];
  questionType?: SurveyQuestionType;
  ratingScale?: number;
}

export type SurveyAnswer = { questionId: string } & (
  { option: string } | { options: string[] } | { text: string } | { rating: number }
);

export function validateSurveyAnswer(question: SurveyQuestionContent, value: Record<string, unknown>): SurveyAnswer {
  const questionId = question.id;
  const fields = ["option", "options", "text", "rating"].filter(key => Object.hasOwn(value, key));
  if (fields.length !== 1) throw new Error("Each question needs exactly one answer.");
  switch (question.questionType ?? "single_choice") {
    case "multiple_choice": {
      const { options } = value;
      if (Array.isArray(options) && options.length && new Set(options).size === options.length &&
          options.every(option => typeof option === "string" && question.options.includes(option))) {
        return { questionId, options };
      }
      break;
    }
    case "text_input":
      if (typeof value.text === "string" && value.text.trim()) return { questionId, text: value.text.trim() };
      break;
    case "rating":
      if (typeof value.rating === "number" && Number.isInteger(value.rating) &&
          value.rating >= 1 && value.rating <= (question.ratingScale ?? 5)) return { questionId, rating: value.rating };
      break;
    case "single_choice":
      if (typeof value.option === "string" && question.options.includes(value.option)) return { questionId, option: value.option };
      throw new Error("Answer is not one of the options");
  }
  throw new Error("Answer is invalid for this question type.");
}

export function surveyAnswerValues(answer: SurveyAnswer): string[] {
  if ("options" in answer) return answer.options;
  if ("text" in answer) return [answer.text];
  if ("rating" in answer) return [String(answer.rating)];
  return [answer.option];
}
