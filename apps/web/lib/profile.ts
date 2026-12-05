import { fetchWithAuth, formatErrorDetail } from "./auth";

export interface QuestionnaireOption {
  value: string;
  label: string;
  description?: string;
}

export interface QuestionnaireItem {
  id: string;
  category: string;
  step_group?: number;
  title: string;
  description: string;
  why_it_matters: string;
  example?: string | null;
  question_type?: "numeric" | "select" | string;
  input_type?: "number" | "select" | "currency" | string;
  options?: QuestionnaireOption[];
  default_value?: any;
  min_value?: number;
  max_value?: number;
  step?: number;
  unit?: string | null;
  required?: boolean;
}

export interface JevDimensionBreakdown {
  question_id: string;
  dimension_name: string;
  judgment: string;
  probabilities: Record<string, number>;
  confidence: number;
  description: string;
}

export interface FinancialHealthSummary {
  monthly_income?: string | number | null;
  monthly_expenses?: string | number | null;
  total_debt?: string | number | null;
  monthly_debt_payment?: string | number | null;
  monthly_surplus?: string | number | null;
  savings_rate_pct?: number | null;
  debt_to_income_pct?: number | null;
  target_emergency_fund?: string | number | null;
  consistency_warnings?: string[];
}

export interface FinancialProfile {
  id: string;
  user_id: string;
  profile_version: number;
  risk_tolerance: string;
  risk_capacity: string;
  investment_horizon: string;
  liquidity_requirement: string;
  primary_goal: string;
  investable_capital: string;
  monthly_contribution: string;
  experience_level: string;
  financial_health?: FinancialHealthSummary | null;
  consistency_warnings?: string[];
  created_at: string;
  updated_at: string;
}

export interface ProfileAssessment {
  id: string;
  financial_profile_id?: string;
  user_id?: string;
  assessment_version: number;
  confidence: number;
  routing_action: "continue" | "gather_more_evidence" | "request_clarification" | "mark_insufficient" | string;
  routing_reason?: string;
  reason?: string;
  follow_up_prompt?: string | null;
  jev_dimensions: JevDimensionBreakdown[];
  answers_summary?: Record<string, any>;
  consistency_warnings?: string[];
  created_at: string;
}

export interface ProfileUpdatePayload {
  investable_capital?: number | string;
  monthly_contribution?: number | string;
  monthly_income?: number | string;
  monthly_expenses?: number | string;
  total_debt?: number | string;
  monthly_debt_payment?: number | string;
  investment_horizon?: string;
  primary_goal?: string;
  experience_level?: string;
  liquidity_requirement?: string;
}

export interface ProfileWithAssessment {
  profile: FinancialProfile;
  assessment: ProfileAssessment;
}

export interface FinancialGoal {
  id: string;
  user_id: string;
  name: string;
  type: string;
  target_amount?: string | null;
  target_date?: string | null;
  priority: number;
  status?: string;
  created_at: string;
  updated_at: string;
}

export async function getQuestionnaire(): Promise<QuestionnaireItem[]> {
  const res = await fetchWithAuth("/api/v1/profile/questionnaire");
  if (!res.ok) {
    throw new Error("Failed to load questionnaire");
  }
  return res.json();
}

export async function submitAssessment(answers: Record<string, any>): Promise<ProfileWithAssessment> {
  const res = await fetchWithAuth("/api/v1/profile/assessment", {
    method: "POST",
    body: JSON.stringify(answers),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => null);
    const detail = errorData ? (errorData.detail ?? errorData.message ?? errorData) : null;
    throw new Error(formatErrorDetail(detail) || "Failed to submit assessment");
  }
  return res.json();
}

export async function getProfile(): Promise<FinancialProfile | null> {
  const res = await fetchWithAuth("/api/v1/profile");
  if (res.status === 404) {
    return null;
  }
  if (!res.ok) {
    const errorData = await res.json().catch(() => null);
    throw new Error(formatErrorDetail(errorData?.detail) || "Failed to fetch financial profile");
  }
  return res.json();
}

export async function getLatestAssessment(): Promise<ProfileAssessment | null> {
  const res = await fetchWithAuth("/api/v1/profile/assessment");
  if (res.status === 404) {
    return null;
  }
  if (!res.ok) {
    const errorData = await res.json().catch(() => null);
    throw new Error(formatErrorDetail(errorData?.detail) || "Failed to fetch assessment");
  }
  return res.json();
}

export async function updateProfile(data: ProfileUpdatePayload): Promise<FinancialProfile> {
  const res = await fetchWithAuth("/api/v1/profile", {
    method: "PUT",
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => null);
    throw new Error(formatErrorDetail(errorData?.detail) || "Failed to update profile");
  }
  return res.json();
}

export async function getGoals(): Promise<FinancialGoal[]> {
  const res = await fetchWithAuth("/api/v1/goals");
  if (!res.ok) {
    const errorData = await res.json().catch(() => null);
    throw new Error(formatErrorDetail(errorData?.detail) || "Failed to fetch goals");
  }
  return res.json();
}

export async function createGoal(goal: {
  name: string;
  type: string;
  target_amount: string;
  target_date: string;
  priority?: number;
  current_amount?: string;
}): Promise<FinancialGoal> {
  const res = await fetchWithAuth("/api/v1/goals", {
    method: "POST",
    body: JSON.stringify(goal),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => null);
    const detail = err ? (err.detail ?? err.message ?? err) : null;
    throw new Error(formatErrorDetail(detail) || "Failed to create goal");
  }
  return res.json();
}

export async function deleteGoal(goalId: string): Promise<void> {
  const res = await fetchWithAuth(`/api/v1/goals/${goalId}`, {
    method: "DELETE",
  });
  if (!res.ok) {
    throw new Error("Failed to delete goal");
  }
}
