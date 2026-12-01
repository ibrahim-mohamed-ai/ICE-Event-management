"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowRight,
  ArrowDown,
  ArrowUp,
  LoaderCircle,
  Plus,
  Save,
  Trash2,
  Eye,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";

type AffiliationType = "INTERNAL" | "EXTERNAL" | "CUSTOM_ACADEMIC";

type AffiliationOption = {
  id: string;
  label: string;
  type: AffiliationType;
  order: number;
  enabled?: boolean;
  codeLabel?: string;
  codePlaceholder?: string;
  codeHelpText?: string;
  faculties?: string[];
  academicYears?: string[];
};

type QType =
  | "ShortText"
  | "LongText"
  | "SingleChoice"
  | "MultiChoice"
  | "Dropdown"
  | "Email"
  | "Phone"
  | "Number"
  | "Date"
  | "YesNo";

type Question = {
  id?: string;
  title: string;
  description?: string | null;
  type: QType;
  options: any[];
  required: boolean;
  order: number;
  enabled: boolean;
  isSystem: boolean;
  systemKey?: string | null;
};

type FormData = {
  eventId: string;
  eventTitle: string;
  title: string | null;
  description: string | null;
  isPublished: boolean;
  registrationFormEnabled: boolean;
  affiliationOptions: AffiliationOption[];
  questions: Question[];
};

const types: QType[] = [
  "ShortText",
  "LongText",
  "SingleChoice",
  "MultiChoice",
  "Dropdown",
  "Email",
  "Phone",
  "Number",
  "Date",
  "YesNo",
];

const labels: Record<QType, string> = {
  ShortText: "نص قصير",
  LongText: "نص طويل",
  SingleChoice: "اختيار واحد",
  MultiChoice: "اختيارات متعددة",
  Dropdown: "قائمة منسدلة",
  Email: "بريد إلكتروني",
  Phone: "رقم هاتف",
  Number: "رقم",
  Date: "تاريخ",
  YesNo: "نعم / لا",
};

export default function EventFormBuilderPage() {
  const params = useParams();
  const id = String(params.id || "");

  const [form, setForm] = React.useState<FormData | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState("");
  const [notice, setNotice] = React.useState("");
  const [previewOpen, setPreviewOpen] = React.useState(false);
  const [previewAffiliation, setPreviewAffiliation] = React.useState("");
  const [facultyInputs, setFacultyInputs] = React.useState<Record<string, string>>({});
  const [yearInputs, setYearInputs] = React.useState<Record<string, string>>({});

  const affiliationOptions = form?.affiliationOptions || [];

  React.useEffect(() => {
    let active = true;

    apiFetch<{ data: FormData }>("/events/" + id + "/form")
      .then((response) => {
        if (!active) return;

        const data = response.data;
        const options = data.affiliationOptions || [];
        const internalOption = options.find((option) => option.type === "INTERNAL");

        setForm({
          ...data,
          affiliationOptions: options,
          // Affiliation is configured in its dedicated section, not as a generic question.
          // Keep the backend system question intact by saving the dedicated affiliationOptions payload.
          questions: (data.questions || []).filter((question) => question.systemKey !== "affiliation"),
        });
        setPreviewAffiliation(internalOption?.id || options[0]?.id || "");
      })
      .catch((fetchError) => {
        if (active) {
          setError(fetchError instanceof Error ? fetchError.message : "تعذر تحميل النموذج.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [id]);

  const updateQuestion = (index: number, patch: Partial<Question>) => {
    setForm((current) =>
      current
        ? {
            ...current,
            questions: current.questions.map((question, questionIndex) =>
              questionIndex === index ? { ...question, ...patch } : question,
            ),
          }
        : current,
    );
  };

  const addQuestion = () => {
    setForm((current) =>
      current
        ? {
            ...current,
            questions: [
              ...current.questions,
              {
                title: "سؤال جديد",
                description: "",
                type: "ShortText",
                options: [],
                required: false,
                enabled: true,
                isSystem: false,
                order: current.questions.length,
              },
            ],
          }
        : current,
    );
  };

  const removeQuestion = (index: number) => {
    setForm((current) =>
      current
        ? {
            ...current,
            questions: current.questions
              .filter((question, questionIndex) => questionIndex !== index)
              .map((question, questionIndex) => ({ ...question, order: questionIndex })),
          }
        : current,
    );
  };

  const moveQuestion = (index: number, delta: number) => {
    setForm((current) => {
      if (!current) return current;
      const next = [...current.questions];
      const target = index + delta;
      if (target < 0 || target >= next.length) return current;
      [next[index], next[target]] = [next[target], next[index]];
      return { ...current, questions: next.map((question, questionIndex) => ({ ...question, order: questionIndex })) };
    });
  };

  const updateAffiliationOption = (optionId: string, patch: Partial<AffiliationOption>) => {
    const currentOption = affiliationOptions.find((option) => option.id === optionId);
    if (!currentOption) return;

    if (currentOption.type === "INTERNAL" && patch.type && patch.type !== "INTERNAL") {
      setError("لا يمكن تغيير نوع الانتماء الداخلي للجامعة.");
      return;
    }

    if (currentOption.type !== "INTERNAL" && patch.type === "INTERNAL") {
      setError("يُسمح باختيار داخلي واحد فقط، ولا يمكن تحويل جهة خارجية إلى جهة داخلية.");
      return;
    }

    setError("");
    setForm((current) =>
      current
        ? {
            ...current,
            affiliationOptions: current.affiliationOptions.map((option) =>
              option.id === optionId ? { ...option, ...patch } : option,
            ),
          }
        : current,
    );
  };

  const addAffiliationOption = () => {
    const nextOrder = affiliationOptions.length;
    const newOption: AffiliationOption = {
      id: "aff_" + Date.now() + "_" + nextOrder,
      label: "Partner University / Institution " + (nextOrder + 1),
      type: "CUSTOM_ACADEMIC",
      order: nextOrder,
      enabled: true,
      codeLabel: "Student / Member Code",
      codePlaceholder: "e.g. 2024-CS-042",
      codeHelpText: "",
      faculties: ["Computer Science", "Engineering"],
      academicYears: ["Year 1", "Year 2", "Year 3", "Year 4"],
    };

    setForm((current) =>
      current
        ? { ...current, affiliationOptions: [...current.affiliationOptions, newOption] }
        : current,
    );
    setPreviewAffiliation(newOption.id);
    setError("");
  };

  const removeAffiliationOption = (optionId: string) => {
    const option = affiliationOptions.find((item) => item.id === optionId);
    if (!option) return;

    if (option.type === "INTERNAL") {
      setError("الانتماء الداخلي للجامعة إلزامي ولا يمكن حذفه.");
      return;
    }

    const nextOptions = affiliationOptions
      .filter((item) => item.id !== optionId)
      .map((item, index) => ({ ...item, order: index }));

    setForm((current) => (current ? { ...current, affiliationOptions: nextOptions } : current));
    if (previewAffiliation === optionId) {
      setPreviewAffiliation(nextOptions.find((item) => item.type === "INTERNAL")?.id || nextOptions[0]?.id || "");
    }
    setError("");
  };

  const moveAffiliationOption = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= affiliationOptions.length) return;

    const nextOptions = [...affiliationOptions];
    [nextOptions[index], nextOptions[target]] = [nextOptions[target], nextOptions[index]];
    const ordered = nextOptions.map((option, optionIndex) => ({ ...option, order: optionIndex }));

    setForm((current) => (current ? { ...current, affiliationOptions: ordered } : current));
  };

  const addFaculty = (optionId: string) => {
    const value = (facultyInputs[optionId] || "").trim();
    const option = affiliationOptions.find((item) => item.id === optionId);
    if (!value || !option) return;
    const currentFaculties = option.faculties || [];
    if (currentFaculties.some((faculty) => faculty.toLowerCase() === value.toLowerCase())) {
      setError("هذه الكلية أو الإدارة مضافة بالفعل.");
      return;
    }

    updateAffiliationOption(optionId, { faculties: [...currentFaculties, value] });
    setFacultyInputs((current) => ({ ...current, [optionId]: "" }));
  };

  const removeFaculty = (optionId: string, facultyIndex: number) => {
    const option = affiliationOptions.find((item) => item.id === optionId);
    if (!option) return;
    updateAffiliationOption(optionId, {
      faculties: (option.faculties || []).filter((_, index) => index !== facultyIndex),
    });
  };

  const addAcademicYear = (optionId: string) => {
    const value = (yearInputs[optionId] || "").trim();
    const option = affiliationOptions.find((item) => item.id === optionId);
    if (!value || !option) return;
    const currentYears = option.academicYears || [];
    if (currentYears.some((year) => year.toLowerCase() === value.toLowerCase())) {
      setError("هذه السنة الدراسية مضافة بالفعل.");
      return;
    }

    updateAffiliationOption(optionId, { academicYears: [...currentYears, value] });
    setYearInputs((current) => ({ ...current, [optionId]: "" }));
  };

  const removeAcademicYear = (optionId: string, yearIndex: number) => {
    const option = affiliationOptions.find((item) => item.id === optionId);
    if (!option) return;
    updateAffiliationOption(optionId, {
      academicYears: (option.academicYears || []).filter((_, index) => index !== yearIndex),
    });
  };

  const save = async () => {
    if (!form) return;
    setSaving(true);
    setError("");
    setNotice("");

    try {
      const payload = {
        title: form.title || form.eventTitle,
        description: form.description || "",
        isPublished: form.isPublished,
        affiliationOptions: form.affiliationOptions,
        questions: form.questions
          .filter((question) => question.systemKey !== "affiliation")
          .map((question, index) => ({
            ...question,
            order: index,
            options: question.options || [],
          })),
      };

      const result = await apiFetch<{ data: FormData }>("/events/" + id + "/form", {
        method: "PUT",
        body: JSON.stringify(payload),
      });

      const saved = result.data;
      setForm({
        ...saved,
        affiliationOptions: saved.affiliationOptions || form.affiliationOptions,
        questions: (saved.questions || []).filter((question) => question.systemKey !== "affiliation"),
      });
      setNotice("تم حفظ إعدادات نموذج التسجيل والانتماء بنجاح.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "تعذر حفظ النموذج.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-64 items-center justify-center text-sm text-[#718788]">
        <LoaderCircle className="ml-2 animate-spin" /> جاري تحميل نموذج التسجيل...
      </div>
    );
  }

  if (!form) {
    return (
      <div className="space-y-4">
        <Link href={"/admin/events/" + id} className="text-xs font-bold text-[#08777B]">
          العودة للفعالية
        </Link>
        <div className="border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {error || "نموذج التسجيل غير متاح."}
        </div>
      </div>
    );
  }

  if (!form.registrationFormEnabled) {
    return (
      <div className="ice-card p-8">
        <h1 className="text-2xl font-black text-[#193B3C]">نموذج التسجيل</h1>
        <p className="mt-3 text-sm leading-7 text-[#718788]">
          هذه الفعالية مضبوطة على نظام الدعوات فقط، ولا تستخدم نموذج تسجيل عام.
        </p>
      </div>
    );
  }

  const previewOption =
    affiliationOptions.find((option) => option.id === previewAffiliation) ||
    affiliationOptions.find((option) => option.type === "INTERNAL") ||
    affiliationOptions[0];

  const needsOptions = (question: Question) =>
    ["SingleChoice", "MultiChoice", "Dropdown"].includes(question.type);

  return (
    <div className="space-y-6">
      <Link href={"/admin/events/" + id} className="inline-flex items-center gap-2 text-xs font-bold text-[#08777B]">
        <ArrowRight size={15} /> العودة للفعالية
      </Link>

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="eyebrow">REGISTRATION FORM BUILDER</div>
          <h1 className="mt-3 text-3xl font-black text-[#193B3C]">نموذج التسجيل</h1>
          <p className="mt-2 text-sm text-[#718788]">{form.eventTitle}</p>
        </div>
        <button
          onClick={save}
          disabled={saving}
          className="inline-flex items-center gap-2 bg-[#073F40] px-5 py-3 text-xs font-bold text-white disabled:opacity-60"
        >
          {saving ? <LoaderCircle size={16} className="animate-spin" /> : <Save size={16} />}
          حفظ النموذج
        </button>
      </div>

      <section className="ice-card space-y-4 p-6">
        <div>
          <label className="text-xs font-bold text-[#315456]">عنوان النموذج</label>
          <input
            value={form.title || ""}
            onChange={(event) => setForm({ ...form, title: event.target.value })}
            className="mt-2 h-11 w-full border border-[#DDE5E1] px-3 text-sm outline-none focus:border-[#08777B]"
          />
        </div>
        <div>
          <label className="text-xs font-bold text-[#315456]">وصف النموذج</label>
          <textarea
            rows={3}
            value={form.description || ""}
            onChange={(event) => setForm({ ...form, description: event.target.value })}
            className="mt-2 w-full border border-[#DDE5E1] p-3 text-sm outline-none focus:border-[#08777B]"
          />
        </div>
        <label className="flex items-center justify-between border border-[#DDE5E1] p-4">
          <span>
            <span className="block text-sm font-bold text-[#193B3C]">نشر نموذج التسجيل</span>
            <span className="mt-1 block text-xs text-[#718788]">
              عند النشر، يصبح النموذج متاحًا في صفحة الفعالية خلال فترة التسجيل.
            </span>
          </span>
          <input
            type="checkbox"
            checked={form.isPublished}
            onChange={(event) => setForm({ ...form, isPublished: event.target.checked })}
            className="h-4 w-4 accent-[#08777B]"
          />
        </label>
      </section>

      <section className="ice-card space-y-5 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-extrabold text-[#193B3C]">اختيارات الانتماء ونوع المشاركة</h2>
            <p className="mt-1 text-xs leading-6 text-[#718788]">
              حدّد الجهات التي يمكن للمشارك الاختيار منها. لكل نوع حقول تحقق مختلفة تظهر تلقائيًا في نموذج التسجيل العام.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setPreviewOpen((open) => !open)}
              className="inline-flex items-center gap-2 border border-[#DDE5E1] px-4 py-2.5 text-xs font-bold text-[#315456]"
            >
              {previewOpen ? <X size={15} /> : <Eye size={15} />}
              {previewOpen ? "إخفاء المعاينة" : "معاينة الحقول"}
            </button>
            <button
              type="button"
              onClick={addAffiliationOption}
              className="inline-flex items-center gap-2 border border-[#08777B] px-4 py-2.5 text-xs font-bold text-[#08777B]"
            >
              <Plus size={15} /> إضافة جهة
            </button>
          </div>
        </div>

        <div className="space-y-4">
          {affiliationOptions.map((option, index) => {
            const isInternal = option.type === "INTERNAL";

            return (
              <article
                key={option.id}
                className={
                  "space-y-4 border p-4 " +
                  (isInternal ? "border-[#A7D5C7] bg-[#F2F8F5]" : "border-[#DDE5E1] bg-white")
                }
              >
                <div className="flex flex-wrap items-start gap-3">
                  <span className="pt-3 text-xs font-mono text-[#829495]">#{index + 1}</span>
                  <div className="min-w-0 flex-1 space-y-2">
                    <input
                      value={option.label}
                      onChange={(event) => updateAffiliationOption(option.id, { label: event.target.value })}
                      placeholder="اسم الانتماء الظاهر للمشارك"
                      className="h-11 w-full border border-[#DDE5E1] bg-white px-3 text-sm font-bold outline-none focus:border-[#08777B]"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      {isInternal ? (
                        <span className="bg-[#DDEFE7] px-2.5 py-1 text-[10px] font-bold text-[#08775E]">
                          طالب من الجامعة — خيار إلزامي
                        </span>
                      ) : (
                        <select
                          value={option.type}
                          onChange={(event) =>
                            updateAffiliationOption(option.id, {
                              type: event.target.value as AffiliationType,
                              ...(event.target.value === "CUSTOM_ACADEMIC"
                                ? {
                                    codeLabel: option.codeLabel || "Student / Member Code",
                                    codePlaceholder: option.codePlaceholder || "e.g. 2024-CS-042",
                                    codeHelpText: option.codeHelpText || "",
                                    faculties:
                                      option.faculties && option.faculties.length > 0
                                        ? option.faculties
                                        : ["Computer Science", "Engineering"],
                                    academicYears:
                                      option.academicYears && option.academicYears.length > 0
                                        ? option.academicYears
                                        : ["Year 1", "Year 2", "Year 3", "Year 4"],
                                  }
                                : {}),
                            })
                          }
                          className="h-9 border border-[#DDE5E1] bg-white px-3 text-xs font-semibold text-[#315456] outline-none"
                        >
                          <option value="CUSTOM_ACADEMIC">جهة أكاديمية مخصصة</option>
                          <option value="EXTERNAL">مشارك خارجي — بالرقم القومي</option>
                        </select>
                      )}
                      <span className="text-[11px] text-[#718788]">
                        {isInternal
                          ? "يتطلب رقم الطالب، ويمكن اختيار الكلية والسنة الدراسية من بيانات الجامعة."
                          : option.type === "CUSTOM_ACADEMIC"
                            ? "يتطلب كودًا خاصًا بالجهة، والكلية أو القسم، والسنة الدراسية. تتم المراجعة يدويًا."
                            : "يتطلب اسم الجهة والرقم القومي المصري وصورة بطاقة الهوية. تتم المراجعة يدويًا."}
                      </span>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      disabled={index === 0}
                      onClick={() => moveAffiliationOption(index, -1)}
                      className="border border-[#DDE5E1] p-2 text-[#718788] disabled:opacity-30"
                      aria-label="تحريك جهة الانتماء لأعلى"
                    >
                      <ArrowUp size={14} />
                    </button>
                    <button
                      type="button"
                      disabled={index === affiliationOptions.length - 1}
                      onClick={() => moveAffiliationOption(index, 1)}
                      className="border border-[#DDE5E1] p-2 text-[#718788] disabled:opacity-30"
                      aria-label="تحريك جهة الانتماء لأسفل"
                    >
                      <ArrowDown size={14} />
                    </button>
                    <button
                      type="button"
                      disabled={isInternal}
                      onClick={() => removeAffiliationOption(option.id)}
                      className="border border-red-200 p-2 text-red-600 disabled:cursor-not-allowed disabled:opacity-30"
                      aria-label="حذف جهة الانتماء"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                {option.type === "CUSTOM_ACADEMIC" ? (
                  <div className="space-y-4 border border-[#DDE5E1] bg-[#F9FBFA] p-4">
                    <div className="grid gap-3 md:grid-cols-3">
                      <div>
                        <label className="text-[11px] font-bold text-[#526B6B]">عنوان حقل الكود</label>
                        <input
                          value={option.codeLabel || ""}
                          onChange={(event) => updateAffiliationOption(option.id, { codeLabel: event.target.value })}
                          placeholder="Student / Member Code"
                          className="mt-1 h-10 w-full border border-[#DDE5E1] bg-white px-3 text-xs outline-none focus:border-[#08777B]"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-bold text-[#526B6B]">النص الإرشادي للكود</label>
                        <input
                          value={option.codePlaceholder || ""}
                          onChange={(event) =>
                            updateAffiliationOption(option.id, { codePlaceholder: event.target.value })
                          }
                          placeholder="e.g. 2024-CS-042"
                          className="mt-1 h-10 w-full border border-[#DDE5E1] bg-white px-3 text-xs outline-none focus:border-[#08777B]"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-bold text-[#526B6B]">تعليمات إضافية للمشارك</label>
                        <input
                          value={option.codeHelpText || ""}
                          onChange={(event) =>
                            updateAffiliationOption(option.id, { codeHelpText: event.target.value })
                          }
                          placeholder="تعليمات اختيارية"
                          className="mt-1 h-10 w-full border border-[#DDE5E1] bg-white px-3 text-xs outline-none focus:border-[#08777B]"
                        />
                      </div>
                    </div>

                    <div className="space-y-2 border-t border-[#E6ECE8] pt-3">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-bold text-[#315456]">الكليات والأقسام المسموح بها</label>
                        <span className="text-[10px] text-[#829495]">{(option.faculties || []).length} اختيار</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {(option.faculties || []).map((faculty, facultyIndex) => (
                          <span
                            key={facultyIndex}
                            className="inline-flex items-center gap-2 border border-[#DDE5E1] bg-white px-3 py-1.5 text-xs font-medium text-[#315456]"
                          >
                            {faculty}
                            <button
                              type="button"
                              onClick={() => removeFaculty(option.id, facultyIndex)}
                              className="font-bold text-[#829495] hover:text-red-600"
                              aria-label={"حذف " + faculty}
                            >
                              ×
                            </button>
                          </span>
                        ))}
                        <div className="flex gap-1.5">
                          <input
                            value={facultyInputs[option.id] || ""}
                            onChange={(event) =>
                              setFacultyInputs((current) => ({ ...current, [option.id]: event.target.value }))
                            }
                            onKeyDown={(event) => {
                              if (event.key === "Enter") {
                                event.preventDefault();
                                addFaculty(option.id);
                              }
                            }}
                            placeholder="إضافة كلية أو قسم"
                            className="h-9 w-40 border border-[#DDE5E1] bg-white px-2 text-xs outline-none focus:border-[#08777B]"
                          />
                          <button
                            type="button"
                            onClick={() => addFaculty(option.id)}
                            className="border border-[#DDE5E1] px-3 text-xs font-bold text-[#08777B]"
                          >
                            إضافة
                          </button>
                        </div>
                      </div>
                      {!option.faculties?.length ? (
                        <p className="text-[10px] leading-5 text-[#829495]">
                          القائمة فارغة؛ سيظهر للمشارك حقل نصي لإدخال الكلية أو القسم.
                        </p>
                      ) : null}
                    </div>

                    <div className="space-y-2 border-t border-[#E6ECE8] pt-3">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-bold text-[#315456]">السنوات الدراسية المسموح بها</label>
                        <span className="text-[10px] text-[#829495]">{(option.academicYears || []).length} اختيار</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {(option.academicYears || []).map((year, yearIndex) => (
                          <span
                            key={yearIndex}
                            className="inline-flex items-center gap-2 border border-[#DDE5E1] bg-white px-3 py-1.5 text-xs font-medium text-[#315456]"
                          >
                            {year}
                            <button
                              type="button"
                              onClick={() => removeAcademicYear(option.id, yearIndex)}
                              className="font-bold text-[#829495] hover:text-red-600"
                              aria-label={"حذف " + year}
                            >
                              ×
                            </button>
                          </span>
                        ))}
                        <div className="flex gap-1.5">
                          <input
                            value={yearInputs[option.id] || ""}
                            onChange={(event) =>
                              setYearInputs((current) => ({ ...current, [option.id]: event.target.value }))
                            }
                            onKeyDown={(event) => {
                              if (event.key === "Enter") {
                                event.preventDefault();
                                addAcademicYear(option.id);
                              }
                            }}
                            placeholder="إضافة سنة دراسية"
                            className="h-9 w-36 border border-[#DDE5E1] bg-white px-2 text-xs outline-none focus:border-[#08777B]"
                          />
                          <button
                            type="button"
                            onClick={() => addAcademicYear(option.id)}
                            className="border border-[#DDE5E1] px-3 text-xs font-bold text-[#08777B]"
                          >
                            إضافة
                          </button>
                        </div>
                      </div>
                      {!option.academicYears?.length ? (
                        <p className="text-[10px] leading-5 text-[#829495]">
                          القائمة فارغة؛ سيظهر للمشارك حقل نصي لإدخال السنة الدراسية.
                        </p>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </article>
            );
          })}

          {!affiliationOptions.length ? (
            <div className="border border-dashed border-[#DDE5E1] p-6 text-center text-xs text-[#829495]">
              لا توجد اختيارات انتماء. يجب إضافة خيار داخلي للجامعة قبل نشر نموذج التسجيل.
            </div>
          ) : null}
        </div>

        {previewOpen ? (
          <div className="space-y-4 border border-[#C7DAD2] bg-[#F7FAF8] p-5">
            <div>
              <h3 className="text-sm font-extrabold text-[#193B3C]">معاينة حقول الانتماء في نموذج التسجيل</h3>
              <p className="mt-1 text-[11px] leading-5 text-[#718788]">
                المعاينة توضح الحقول التي ستظهر للمشارك بناءً على نوع الانتماء الذي يختاره.
              </p>
            </div>
            <div className="space-y-2">
              <label className="text-xs font-bold text-[#315456]">نوع المشاركة *</label>
              <div className="flex flex-wrap gap-3">
                {affiliationOptions.filter((option) => option.enabled !== false).map((option) => (
                  <label key={option.id} className="flex cursor-pointer items-center gap-2 text-xs text-[#526B6B]">
                    <input
                      type="radio"
                      name="affiliation-preview"
                      checked={previewAffiliation === option.id}
                      onChange={() => setPreviewAffiliation(option.id)}
                      className="accent-[#08777B]"
                    />
                    {option.label}
                    <span className="text-[10px] text-[#829495]">
                      {option.type === "INTERNAL"
                        ? "داخلي"
                        : option.type === "CUSTOM_ACADEMIC"
                          ? "أكاديمي مخصص"
                          : "خارجي"}
                    </span>
                  </label>
                ))}
              </div>
            </div>

            {previewOption?.type === "CUSTOM_ACADEMIC" ? (
              <div className="space-y-3 border-t border-[#E0E9E4] pt-4">
                <div>
                  <label className="text-xs font-bold text-[#315456]">
                    {previewOption.codeLabel || "Student / Member Code"} *
                  </label>
                  <input
                    disabled
                    placeholder={previewOption.codePlaceholder || "أدخل الكود"}
                    className="mt-1 h-10 w-full border border-[#DDE5E1] bg-white px-3 text-xs"
                  />
                  {previewOption.codeHelpText ? (
                    <p className="mt-1 text-[10px] text-[#829495]">{previewOption.codeHelpText}</p>
                  ) : null}
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="text-xs font-bold text-[#315456]">الكلية / القسم *</label>
                    {previewOption.faculties?.length ? (
                      <select disabled className="mt-1 h-10 w-full border border-[#DDE5E1] bg-white px-3 text-xs">
                        <option>اختيار الكلية ({previewOption.faculties.length} اختيارات)</option>
                      </select>
                    ) : (
                      <input disabled placeholder="أدخل الكلية أو القسم" className="mt-1 h-10 w-full border border-[#DDE5E1] bg-white px-3 text-xs" />
                    )}
                  </div>
                  <div>
                    <label className="text-xs font-bold text-[#315456]">السنة الدراسية *</label>
                    {previewOption.academicYears?.length ? (
                      <select disabled className="mt-1 h-10 w-full border border-[#DDE5E1] bg-white px-3 text-xs">
                        <option>اختيار السنة ({previewOption.academicYears.length} اختيارات)</option>
                      </select>
                    ) : (
                      <input disabled placeholder="أدخل السنة الدراسية" className="mt-1 h-10 w-full border border-[#DDE5E1] bg-white px-3 text-xs" />
                    )}
                  </div>
                </div>
              </div>
            ) : previewOption?.type === "EXTERNAL" ? (
              <div className="grid gap-3 border-t border-[#E0E9E4] pt-4 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-bold text-[#315456]">الجامعة / الجهة *</label>
                  <input disabled placeholder="اسم الجامعة أو الجهة" className="mt-1 h-10 w-full border border-[#DDE5E1] bg-white px-3 text-xs" />
                </div>
                <div>
                  <label className="text-xs font-bold text-[#315456]">الرقم القومي (14 رقمًا) *</label>
                  <input disabled placeholder="30201011234567" className="mt-1 h-10 w-full border border-[#DDE5E1] bg-white px-3 text-xs" />
                </div>
                <div className="border border-dashed border-[#C8D8D1] p-4 text-xs text-[#718788] sm:col-span-2">
                  رفع صورة بطاقة الرقم القومي *
                </div>
              </div>
            ) : (
              <div className="grid gap-3 border-t border-[#E0E9E4] pt-4 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-bold text-[#315456]">رقم الطالب *</label>
                  <input disabled placeholder="مثال: 2101234" className="mt-1 h-10 w-full border border-[#DDE5E1] bg-white px-3 text-xs" />
                </div>
                <div>
                  <label className="text-xs font-bold text-[#315456]">الكلية</label>
                  <input disabled placeholder="اختيار الكلية" className="mt-1 h-10 w-full border border-[#DDE5E1] bg-white px-3 text-xs" />
                </div>
                <div>
                  <label className="text-xs font-bold text-[#315456]">السنة الدراسية</label>
                  <input disabled placeholder="اختيار السنة الدراسية" className="mt-1 h-10 w-full border border-[#DDE5E1] bg-white px-3 text-xs" />
                </div>
              </div>
            )}
          </div>
        ) : null}
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-[#193B3C]">الأسئلة والحقول</h2>
          <p className="mt-1 text-xs text-[#718788]">
            حقول النظام الأساسية محمية، ويمكنك إضافة وترتيب الحقول المخصصة.
          </p>
        </div>
        <button
          onClick={addQuestion}
          className="inline-flex items-center gap-2 border border-[#08777B] px-4 py-2.5 text-xs font-bold text-[#08777B]"
        >
          <Plus size={15} /> إضافة سؤال
        </button>
      </div>

      <div className="space-y-4">
        {form.questions.map((question, index) => (
          <article key={question.id || "new-" + index} className="ice-card p-5">
            <div className="flex items-start gap-3">
              <div className="mt-2 text-[#A6B2AE]">⋮⋮</div>
              <div className="min-w-0 flex-1 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-[#C39A3B]">سؤال {index + 1}</span>
                    {question.isSystem ? (
                      <span className="bg-[#EAF2EF] px-2 py-1 text-[10px] font-bold text-[#08777B]">
                        حقل أساسي
                      </span>
                    ) : null}
                  </div>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      disabled={index === 0}
                      onClick={() => moveQuestion(index, -1)}
                      className="border border-[#DDE5E1] p-2 text-[#718788] disabled:opacity-30"
                      aria-label="تحريك لأعلى"
                    >
                      <ArrowUp size={14} />
                    </button>
                    <button
                      type="button"
                      disabled={index === form.questions.length - 1}
                      onClick={() => moveQuestion(index, 1)}
                      className="border border-[#DDE5E1] p-2 text-[#718788] disabled:opacity-30"
                      aria-label="تحريك لأسفل"
                    >
                      <ArrowDown size={14} />
                    </button>
                    {!question.isSystem ? (
                      <button
                        type="button"
                        onClick={() => removeQuestion(index)}
                        className="border border-red-200 p-2 text-red-600"
                        aria-label="حذف السؤال"
                      >
                        <Trash2 size={14} />
                      </button>
                    ) : null}
                  </div>
                </div>

                <div className="grid gap-4 md:grid-cols-[1fr_220px]">
                  <div>
                    <label className="text-[11px] font-bold text-[#718788]">نص السؤال</label>
                    <input
                      disabled={question.isSystem}
                      value={question.title}
                      onChange={(event) => updateQuestion(index, { title: event.target.value })}
                      className="mt-1 h-11 w-full border border-[#DDE5E1] px-3 text-sm outline-none focus:border-[#08777B] disabled:bg-[#F5F7F5]"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-[#718788]">نوع الإجابة</label>
                    <select
                      disabled={question.isSystem}
                      value={question.type}
                      onChange={(event) =>
                        updateQuestion(index, { type: event.target.value as QType, options: [] })
                      }
                      className="mt-1 h-11 w-full border border-[#DDE5E1] bg-white px-3 text-xs disabled:bg-[#F5F7F5]"
                    >
                      {types.map((type) => (
                        <option key={type} value={type}>
                          {labels[type]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-bold text-[#718788]">وصف مساعد (اختياري)</label>
                  <input
                    disabled={question.isSystem}
                    value={question.description || ""}
                    onChange={(event) => updateQuestion(index, { description: event.target.value })}
                    className="mt-1 h-10 w-full border border-[#DDE5E1] px-3 text-xs disabled:bg-[#F5F7F5]"
                  />
                </div>

                {needsOptions(question) ? (
                  <div>
                    <label className="text-[11px] font-bold text-[#718788]">الاختيارات (كل اختيار في سطر)</label>
                    <textarea
                      disabled={question.isSystem}
                      rows={3}
                      value={(question.options || [])
                        .map((value: any) =>
                          typeof value === "string" ? value : String(value.label || value.value || value.id || ""),
                        )
                        .join("\n")}
                      onChange={(event) =>
                        updateQuestion(index, {
                          options: event.target.value.split("\n").map((value) => value.trim()).filter(Boolean),
                        })
                      }
                      className="mt-1 w-full border border-[#DDE5E1] p-3 text-xs disabled:bg-[#F5F7F5]"
                    />
                  </div>
                ) : null}

                <div className="flex flex-wrap gap-5 border-t border-[#EEF1EE] pt-4">
                  <label className="flex items-center gap-2 text-xs text-[#526B6B]">
                    <input
                      type="checkbox"
                      checked={question.required}
                      disabled={question.isSystem}
                      onChange={(event) => updateQuestion(index, { required: event.target.checked })}
                      className="accent-[#08777B]"
                    />
                    مطلوب
                  </label>
                  <label className="flex items-center gap-2 text-xs text-[#526B6B]">
                    <input
                      type="checkbox"
                      checked={question.enabled !== false}
                      disabled={question.isSystem}
                      onChange={(event) => updateQuestion(index, { enabled: event.target.checked })}
                      className="accent-[#08777B]"
                    />
                    مفعّل
                  </label>
                </div>
              </div>
            </div>
          </article>
        ))}
      </div>

      {notice ? (
        <div className="border border-[#C7E5D9] bg-[#EEF8F3] p-3 text-xs text-[#217B68]">{notice}</div>
      ) : null}
      {error ? <div className="border border-red-200 bg-red-50 p-3 text-xs text-red-700">{error}</div> : null}

      <div className="flex justify-end">
        <button
          onClick={save}
          disabled={saving}
          className="inline-flex items-center gap-2 bg-[#073F40] px-6 py-3 text-xs font-bold text-white disabled:opacity-60"
        >
          {saving ? <LoaderCircle size={16} className="animate-spin" /> : <Save size={16} />}
          حفظ النموذج
        </button>
      </div>
    </div>
  );
}
