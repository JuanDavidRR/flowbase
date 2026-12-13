import {
  useEffect,
  useId,
  useRef,
  useState,
  type FocusEvent,
  type SubmitEvent,
} from "react";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { companySizes } from "@/data/site";

const SELECTED_PLAN_STORAGE_KEY = "flowbase:selectedPlan";
const UTM_STORAGE_KEY = "flowbase:utm";

type UtmParams = {
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
};

type FormValues = {
  name: string;
  email: string;
  company: string;
  companySize: string;
};

type FormErrors = Partial<Record<keyof FormValues, string>>;

const initialValues: FormValues = {
  name: "",
  email: "",
  company: "",
  companySize: "",
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function pushDataLayerEvent(
  event: string,
  params: Record<string, unknown> = {},
) {
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({ event, ...params });
}

function validate(values: FormValues): FormErrors {
  const errors: FormErrors = {};

  if (!values.name.trim()) {
    errors.name = "Enter your full name.";
  }

  if (!values.email.trim()) {
    errors.email = "Enter your work email.";
  } else if (!EMAIL_PATTERN.test(values.email.trim())) {
    errors.email = "Enter a valid email address.";
  }

  if (!values.companySize) {
    errors.companySize = "Select your company size.";
  }

  return errors;
}

// GA4 client_id from the _ga cookie ("GA1.1.123.456" -> "123.456"). It is the
// same value BigQuery exports as user_pseudo_id. Undefined if GA4 is blocked
// or has not set the cookie yet.
function getGaClientId(): string | undefined {
  return document.cookie.match(/(?:^|;\s*)_ga=GA\d+\.\d+\.(\d+\.\d+)/)?.[1];
}

// Interest shown in this visit before submitting, read from the dataLayer:
// plan click = 3, annual billing = 2, feature opened = 1. Each signal counts
// once. Same weights as the BigQuery query, which also sees past visits.
function getInterestLevel(): "alto" | "medio" | "bajo" {
  const events = (window.dataLayer ?? []) as Array<Record<string, unknown>>;
  const saw = (name: string) => events.some((entry) => entry.event === name);
  const sawAnnual = events.some(
    (entry) =>
      entry.event === "toggle_billing" && entry.billingPeriod === "annual",
  );
  const score =
    (saw("select_plan") ? 3 : 0) +
    (sawAnnual ? 2 : 0) +
    (saw("feature_expand") ? 1 : 0);
  return score >= 3 ? "alto" : score >= 1 ? "medio" : "bajo";
}

export default function DemoRequestForm() {
  const formId = useId();
  const [values, setValues] = useState<FormValues>(initialValues);
  const [errors, setErrors] = useState<FormErrors>({});
  const [submitted, setSubmitted] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState<string | null>(null);
  const hasStartedRef = useRef(false);
  const successHeadingRef = useRef<HTMLHeadingElement>(null);
  const utmRef = useRef<UtmParams>({
    utm_source: null,
    utm_medium: null,
    utm_campaign: null,
  });

  // Picks up the plan chosen on the pricing section: sessionStorage covers
  // this island mounting after the click (client:visible), the custom event
  // covers it already being mounted when a different plan is picked.
  useEffect(() => {
    const stored = sessionStorage.getItem(SELECTED_PLAN_STORAGE_KEY);
    if (stored) setSelectedPlan(stored);

    // UTM params captured on page load (see Layout.astro) - read once, no
    // re-render needed since they're only used at submit time.
    const storedUtm = sessionStorage.getItem(UTM_STORAGE_KEY);
    if (storedUtm) {
      try {
        utmRef.current = JSON.parse(storedUtm);
      } catch {
        // Ignore malformed storage - submits without UTM data.
      }
    }

    function handlePlanSelected(event: Event) {
      const planName = (event as CustomEvent<{ planName: string }>).detail
        ?.planName;
      if (planName) setSelectedPlan(planName);
    }

    window.addEventListener("flowbase:plan-selected", handlePlanSelected);
    return () =>
      window.removeEventListener("flowbase:plan-selected", handlePlanSelected);
  }, []);

  function handleFormFocus(_event: FocusEvent<HTMLFormElement>) {
    if (hasStartedRef.current) return;
    hasStartedRef.current = true;
    pushDataLayerEvent("form_start", { form_name: "demo_request" });
  }

  function updateField<K extends keyof FormValues>(
    field: K,
    value: FormValues[K],
  ) {
    setValues((prev) => ({ ...prev, [field]: value }));
  }

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();

    const nextErrors = validate(values);
    setErrors(nextErrors);

    if (Object.keys(nextErrors).length > 0) {
      return;
    }

    setSubmitError(null);
    setIsSubmitting(true);

    try {
      const response = await fetch("/api/hubspot-lead", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...values,
          selectedPlan,
          ...utmRef.current,
          ga_client_id: getGaClientId(),
          ab_variant: document.documentElement.dataset.abVariant,
          interest_level: getInterestLevel(),
        }),
      });

      if (!response.ok) {
        throw new Error(`HubSpot submission failed (${response.status})`);
      }

      pushDataLayerEvent("form_submit", {
        form_name: "demo_request",
        company_size: values.companySize,
        plan_name: selectedPlan ?? undefined,
      });

      setSubmitted(true);
      requestAnimationFrame(() => successHeadingRef.current?.focus());
    } catch (error) {
      console.error("[Flowbase demo] Failed to send lead to HubSpot:", error);
      setSubmitError("Something went wrong. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  if (submitted) {
    return (
      <div
        role="status"
        className="rounded-xl border border-border bg-card p-6 text-center sm:p-8"
      >
        <h3
          ref={successHeadingRef}
          tabIndex={-1}
          className="font-heading text-lg font-semibold focus:outline-none"
        >
          Thanks, {values.name.split(" ")[0] || "there"}!
        </h3>
        <p className="mt-2 text-sm text-gray-600 ">
          We received your request and will reach out to {values.email} shortly.
        </p>
      </div>
    );
  }

  return (
    <form
      noValidate
      id={formId}
      onFocusCapture={handleFormFocus}
      onSubmit={handleSubmit}
      className="flex flex-col gap-5 rounded-xl border border-border bg-card p-6 sm:p-8"
    >
      {selectedPlan && (
        <div className="flex items-center gap-2 ">
          <Badge className="bg-indigo-100 text-indigo-800">
            You selected: {selectedPlan} plan
          </Badge>
        </div>
      )}
      <input type="hidden" name="selectedPlan" value={selectedPlan ?? ""} />

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${formId}-name`}>Full name</Label>
        <Input
          id={`${formId}-name`}
          name="name"
          autoComplete="name"
          value={values.name}
          onChange={(event) => updateField("name", event.target.value)}
          aria-invalid={Boolean(errors.name)}
          aria-describedby={errors.name ? `${formId}-name-error` : undefined}
          required
        />
        {errors.name && (
          <p
            id={`${formId}-name-error`}
            role="alert"
            className="text-sm text-destructive"
          >
            {errors.name}
          </p>
        )}
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${formId}-email`}>Work email</Label>
        <Input
          id={`${formId}-email`}
          name="email"
          type="email"
          autoComplete="email"
          value={values.email}
          onChange={(event) => updateField("email", event.target.value)}
          aria-invalid={Boolean(errors.email)}
          aria-describedby={errors.email ? `${formId}-email-error` : undefined}
          required
        />
        {errors.email && (
          <p
            id={`${formId}-email-error`}
            role="alert"
            className="text-sm text-destructive"
          >
            {errors.email}
          </p>
        )}
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${formId}-company`}>Company (optional)</Label>
        <Input
          id={`${formId}-company`}
          name="company"
          autoComplete="organization"
          value={values.company}
          onChange={(event) => updateField("company", event.target.value)}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${formId}-company-size`}>Company size</Label>
        <Select
          name="companySize"
          value={values.companySize || null}
          onValueChange={(value) =>
            updateField("companySize", (value as string) ?? "")
          }
        >
          <SelectTrigger
            id={`${formId}-company-size`}
            className="w-full"
            aria-invalid={Boolean(errors.companySize)}
            aria-describedby={
              errors.companySize ? `${formId}-company-size-error` : undefined
            }
          >
            <SelectValue placeholder="Select an option" />
          </SelectTrigger>
          <SelectContent>
            {companySizes.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {errors.companySize && (
          <p
            id={`${formId}-company-size-error`}
            role="alert"
            className="text-sm text-destructive"
          >
            {errors.companySize}
          </p>
        )}
      </div>

      {submitError && (
        <p role="alert" className="text-sm text-destructive">
          {submitError}
        </p>
      )}

      <Button type="submit" className="mt-2 w-full" size="lg" disabled={isSubmitting}>
        {isSubmitting ? "Sending..." : "Request a demo"}
      </Button>
    </form>
  );
}
