"use client";

import {
  formatLamportsAsSol,
  parseSolToLamports,
  principalLamports,
  type BountyCategory,
  type VerificationMethod,
} from "@solversbounty/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  categoryLabels,
  difficultyLabels,
  questionTypeLabels,
  statusLabels,
} from "@/lib/labels";
import { useAuthSession } from "@/features/auth/auth-session";
import { apiBaseUrl } from "@/features/auth/auth-client";
import { BountyClientError, bountyWriteBody, createBounty, updateBounty, type BountyDraft } from "./bounty-api";
import { createBountyFormSchema, type CreateBountyFormValues } from "./create-bounty-schema";
import { CreatorStepper } from "./creator-stepper";
import { QuestionListEditor } from "./question-list-editor";

const categories = Object.entries(categoryLabels) as [BountyCategory, string][];
const difficulties = Object.entries(difficultyLabels);

const WIZARD_STEPS = [
  { id: "details", label: "Challenge Details" },
  { id: "questions", label: "Questions" },
  { id: "rules", label: "Rules & Participation" },
  { id: "rewards", label: "Rewards & Funding" },
  { id: "review", label: "Review & Preview" },
] as const;

const STEP_FIELDS: (keyof CreateBountyFormValues)[][] = [
  ["title", "description", "instructions", "category", "difficulty"],
  ["questions"],
  ["attemptLimit", "deadline", "consentAcknowledged"],
  ["rewardSol", "maxRewardedSolvers"],
  [],
];

export function CreateBountyForm({
  bountyId,
  initial,
}: {
  bountyId?: string;
  initial?: Partial<CreateBountyFormValues>;
}) {
  const { session } = useAuthSession();
  const [step, setStep] = useState(0);
  const [saved, setSaved] = useState<BountyDraft | null>(null);
  const [phase, setPhase] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [message, setMessage] = useState<string | null>(null);
  const schema = useMemo(() => createBountyFormSchema(new Date()), []);
  const form = useForm<CreateBountyFormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      title: "",
      description: "",
      instructions: "",
      category: "logic",
      questions: [
        {
          orderIndex: 0,
          questionType: "short_answer",
          prompt: "",
          expectedAnswer: "",
          verificationMethod: "exact",
        },
      ],
      rewardSol: "",
      maxRewardedSolvers: 10,
      attemptLimit: 3,
      deadline: "",
      difficulty: "introductory",
      consentAcknowledged: false,
      ...initial,
    },
  });

  const rewardSol = useWatch({ control: form.control, name: "rewardSol" });
  const maxRewardedSolvers = useWatch({ control: form.control, name: "maxRewardedSolvers" });
  const rewardLamports = parseSolToLamports(rewardSol);
  const principalValue =
    rewardLamports !== null && Number.isInteger(maxRewardedSolvers) && maxRewardedSolvers > 0
      ? principalLamports(rewardLamports, maxRewardedSolvers)
      : null;
  const principal = principalValue === null ? null : formatLamportsAsSol(principalValue);
  // Display estimate only. The API computes and stores the authoritative commission (ADR-007).
  const commissionValue = principalValue === null ? null : (principalValue * 5n) / 100n;
  const commission = commissionValue === null ? null : formatLamportsAsSol(commissionValue);
  const total =
    principalValue === null || commissionValue === null
      ? null
      : formatLamportsAsSol(principalValue + commissionValue);

  const handleNext = async () => {
    const fields = STEP_FIELDS[step] ?? [];
    const valid = fields.length === 0 ? true : await form.trigger(fields);
    if (valid) {
      setStep((prev) => Math.min(prev + 1, WIZARD_STEPS.length - 1));
    }
  };

  const handleBack = () => {
    setStep((prev) => Math.max(prev - 1, 0));
  };

  const values = useWatch({ control: form.control });

  return (
    <div className="mt-4">
      {!bountyId ? (
        <CreatorStepper current="draft" isSignedIn={Boolean(session)} bountyId={saved?.id} />
      ) : null}
      <nav aria-label="Wizard steps" className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
        {WIZARD_STEPS.map((item, idx) => {
          const isCurrent = idx === step;
          const isCompleted = idx < step;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                if (idx <= step) setStep(idx);
              }}
              disabled={idx > step}
              aria-current={isCurrent ? "step" : undefined}
              className={`rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
                isCurrent
                  ? "border-brand-purple bg-brand-purple/15 font-semibold text-foreground"
                  : isCompleted
                    ? "border-brand-green/40 bg-card text-foreground hover:border-brand-green"
                    : "border-border/60 bg-muted/50 text-muted-foreground opacity-70"
              }`}
            >
              <span className="block font-mono text-[10px] uppercase text-muted-foreground">
                Step {idx + 1}
              </span>
              <span className="block truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>
      {!session ? (
        <p
          className="mb-4 rounded-lg border border-warning/35 bg-warning/10 px-3.5 py-2 text-xs text-muted-foreground"
          role="status"
        >
          <span className="font-medium text-foreground">Connect Phantom in the header before saving.</span> You can
          fill out the form below first — signing in does not send SOL.
        </p>
      ) : null}
    <form
      className="grid gap-8"
      method="post"
      action="/bounties/create"
      autoComplete="off"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit(
          async (values) => {
            if (!session) {
              setPhase("error");
              setMessage("Sign in before saving a draft.");
              return;
            }
            setPhase("saving");
            setMessage(null);
            try {
              const body = bountyWriteBody(values);
              const draft = bountyId
                ? await updateBounty(apiBaseUrl(), session.csrfToken, bountyId, body)
                : await createBounty(apiBaseUrl(), session.csrfToken, body);
              setSaved(draft);
              setPhase("saved");
            } catch (caught) {
              setSaved(null);
              setPhase("error");
              setMessage(caught instanceof BountyClientError ? caught.message : "The bounty could not be saved.");
            }
          },
          (errors) => {
            const firstError = Object.values(errors).find((e) => e?.message)?.message;
            setPhase("error");
            setMessage(
              typeof firstError === "string"
                ? firstError
                : "Please check all required fields across previous steps before saving.",
            );
          },
        )(event);
      }}
    >
      <section className={`surface grid gap-4 p-5 sm:p-6 ${step === 0 ? "animate-in fade-in slide-in-from-bottom-2 duration-200" : "hidden"}`}>
        <SectionHeading step="1" title="Challenge Details" />
        <Field label="Bounty title" error={form.formState.errors.title?.message} htmlFor="title">
          <Input id="title" {...form.register("title")} />
        </Field>
        <Field
          label="Description"
          error={form.formState.errors.description?.message}
          htmlFor="description"
        >
          <Textarea id="description" {...form.register("description")} />
        </Field>
        <Field
          label="Instructions"
          error={form.formState.errors.instructions?.message}
          htmlFor="instructions"
          hint="Optional public guidance. Do not put the expected answer here."
        >
          <Textarea id="instructions" {...form.register("instructions")} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Category" error={form.formState.errors.category?.message} htmlFor="category">
            <Select id="category" {...form.register("category")}>
              {categories.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="Difficulty"
            error={form.formState.errors.difficulty?.message}
            htmlFor="difficulty"
            hint="Preview label only. It is not a stored bounty field."
          >
            <Select id="difficulty" {...form.register("difficulty")}>
              {difficulties.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </section>

      <section className={`surface grid gap-4 p-5 sm:p-6 ${step === 1 ? "animate-in fade-in slide-in-from-bottom-2 duration-200" : "hidden"}`}>
        <SectionHeading step="2" title="Questions" />
        <QuestionListEditor form={form} />
      </section>

      <section className={`surface grid gap-4 p-5 sm:p-6 ${step === 2 ? "animate-in fade-in slide-in-from-bottom-2 duration-200" : "hidden"}`}>
        <SectionHeading step="3" title="Rules & Participation" />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Attempt limit"
            error={form.formState.errors.attemptLimit?.message}
            htmlFor="attemptLimit"
            hint="Proposed maximum is 10."
          >
            <Input
              id="attemptLimit"
              type="number"
              min={1}
              max={10}
              {...form.register("attemptLimit", { valueAsNumber: true })}
            />
          </Field>
          <Field label="Deadline" error={form.formState.errors.deadline?.message} htmlFor="deadline">
            <Input id="deadline" type="datetime-local" {...form.register("deadline")} />
          </Field>
        </div>
        <div className="mt-2 rounded-xl border border-border bg-card/50 p-4">
          <h3 className="text-sm font-semibold">Research consent</h3>
          <p className="mt-1.5 text-sm leading-6 text-muted-foreground">
            Policy version research-consent-v1. A solving session cannot start until the solver
            accepts it. The record covers wallet address, attempts, times, submitted answers, and
            public chain transfers. The platform is privacy-conscious and pseudonymous.
          </p>
          <label className="mt-3 flex items-start gap-3 text-sm leading-6">
            <input
              type="checkbox"
              className="mt-1 size-4 accent-brand-purple"
              {...form.register("consentAcknowledged")}
            />
            <span>I understand solvers must accept this research consent before a session starts.</span>
          </label>
          {form.formState.errors.consentAcknowledged?.message ? (
            <p className="mt-2 text-sm text-destructive" role="alert">
              {form.formState.errors.consentAcknowledged.message}
            </p>
          ) : null}
        </div>
      </section>

      <section className={`surface grid gap-4 p-5 sm:p-6 ${step === 3 ? "animate-in fade-in slide-in-from-bottom-2 duration-200" : "hidden"}`}>
        <SectionHeading step="4" title="Rewards & Funding" />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Reward per solver (SOL)"
            error={form.formState.errors.rewardSol?.message}
            htmlFor="rewardSol"
            hint="Devnet SOL. The server will store lamports."
          >
            <Input id="rewardSol" inputMode="decimal" {...form.register("rewardSol")} />
          </Field>
          <Field
            label="Max rewarded solvers"
            error={form.formState.errors.maxRewardedSolvers?.message}
            htmlFor="maxRewardedSolvers"
          >
            <Input
              id="maxRewardedSolvers"
              type="number"
              min={1}
              {...form.register("maxRewardedSolvers", { valueAsNumber: true })}
            />
          </Field>
        </div>
        <div className="rounded-xl border border-brand-green/25 bg-brand-green/[0.05] p-4" aria-live="polite">
          <h3 className="text-xs font-semibold tracking-[0.12em] text-brand-green uppercase">Reward calculation preview</h3>
          <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-muted-foreground">Reward pool</dt>
              <dd className="mt-1 font-mono text-lg text-reward">{principal ?? "—"} SOL</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Commission (5%, paid separately)</dt>
              <dd className="mt-1 font-mono text-lg">{commission ?? "—"} SOL</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Total to fund</dt>
              <dd className="mt-1 font-mono text-lg font-semibold">{total ?? "—"} SOL</dd>
            </div>
          </dl>
          <p className="mt-3 text-xs leading-5 text-muted-foreground">
            Reward per solver times max rewarded solvers, plus the platform commission. This is an
            estimate. The server stores the final amounts, and saving does not fund the pool.
          </p>
        </div>
      </section>

      {step === 4 ? (
        <section className="surface animate-in fade-in slide-in-from-bottom-2 grid gap-5 p-5 duration-200 sm:p-6">
          <SectionHeading step="5" title="Review & Solver Preview" />
          <div className="rounded-xl border border-border bg-muted/50 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-semibold">{values.title || "Untitled challenge"}</h3>
              <span className="rounded-full border border-brand-purple/40 bg-brand-purple/15 px-2.5 py-0.5 text-xs font-medium text-brand-purple">
                {values.category ? categoryLabels[values.category] : "Logic"}
              </span>
            </div>
            <p className="text-sm text-muted-foreground whitespace-pre-wrap">{values.description}</p>
            {values.instructions ? (
              <p className="text-xs text-muted-foreground border-t border-border/50 pt-2">
                Instructions: {values.instructions}
              </p>
            ) : null}
          </div>

          <div className="space-y-3">
            <h4 className="text-sm font-semibold">Solver Preview (expected answers hidden)</h4>
            {(values.questions ?? []).map((q, idx) => (
              <div key={idx} className="rounded-lg border border-border/70 bg-muted/40 p-3 space-y-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>Question {idx + 1}</span>
                  <span>{q.questionType ? questionTypeLabels[q.questionType] : "Short answer"}</span>
                </div>
                <p className="text-sm text-foreground">{q.prompt || "No prompt entered."}</p>
                {q.questionType === "multiple_choice" && q.options && q.options.length > 0 ? (
                  <ul className="grid gap-1.5 sm:grid-cols-2 pt-1">
                    {q.options.map((opt, optIdx) => (
                      <li
                        key={optIdx}
                        className="rounded border border-border/60 bg-card px-2.5 py-1.5 text-xs text-foreground"
                      >
                        {opt}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ))}
          </div>

          <dl className="grid gap-3 rounded-xl border border-brand-green/25 bg-brand-green/[0.05] p-4 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-muted-foreground">Reward pool</dt>
              <dd className="font-mono text-reward">{principal ?? "—"} SOL</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">5% Commission</dt>
              <dd className="font-mono">{commission ?? "—"} SOL</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Total funding</dt>
              <dd className="font-mono font-semibold">{total ?? "—"} SOL</dd>
            </div>
          </dl>
        </section>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button type="button" variant="outline" onClick={handleBack} disabled={step === 0}>
          Back
        </Button>
        {step < WIZARD_STEPS.length - 1 ? (
          <Button type="button" onClick={() => void handleNext()}>
            Next
          </Button>
        ) : (
          <Button type="submit" disabled={phase === "saving"}>
            {phase === "saving" ? "Saving draft" : bountyId ? "Update draft" : "Save draft"}
          </Button>
        )}
      </div>
      {message ? (
        <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
          {message}
        </p>
      ) : null}

      {saved && phase === "saved" ? (
        <section className="surface gradient-border relative overflow-hidden p-5 sm:p-6" aria-live="polite">
          <h2 className="text-lg font-semibold">Draft saved</h2>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            {saved.title} is a draft. The expected answer is stored by the API and is not shown here.
            No deposit was created.
          </p>
          <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">Status</dt>
              <dd>{saved.status}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Reward pool</dt>
              <dd className="font-mono text-reward">{formatLamportsAsSol(BigInt(saved.principalLamports))} SOL</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Commission, paid separately</dt>
              <dd className="font-mono">{formatLamportsAsSol(BigInt(saved.commissionLamports))} SOL</dd>
            </div>
          </dl>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <Button asChild>
              <Link href={`/bounties/${saved.id}/fund`}>Continue to funding →</Link>
            </Button>
            <Button variant="outline" asChild>
              <Link href={`/bounties/${saved.id}/edit`}>Edit draft</Link>
            </Button>
            <Button variant="ghost" asChild>
              <Link href="/dashboard">My bounties</Link>
            </Button>
          </div>
        </section>
      ) : null}
    </form>
    </div>
  );
}

function Field({
  label,
  htmlFor,
  hint,
  error,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <Label htmlFor={htmlFor}>{label}</Label>
      <div className="mt-1.5">{children}</div>
      {hint ? <p className="mt-1.5 text-xs leading-5 text-muted-foreground">{hint}</p> : null}
      {error ? (
        <p className="mt-1.5 text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function SectionHeading({ step, title }: { step: string; title: string }) {
  return (
    <h2 className="flex items-center gap-3 text-lg font-semibold">
      <span className="grid size-7 place-items-center rounded-full bg-brand-gradient font-mono text-xs font-bold text-primary-foreground" aria-hidden="true">
        {step}
      </span>
      {title}
    </h2>
  );
}