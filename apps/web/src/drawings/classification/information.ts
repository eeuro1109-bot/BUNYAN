import type { Kind } from "./model.ts";
import type { Element } from "../schema.ts";
export const numbers = (v: string) =>
  v
    .replace(/[٠-٩۰-۹]/g, (c) => String(c.charCodeAt(0) & 15))
    .replaceAll("٫", ".");

// Only unequivocal annotation records. Preserve the source mark in the page index.
export function annotation(raw: string) {
  const s = numbers(raw).trim();
  if (
    /^(?:[A-Z]{1,4}[-_]\d{2,5}|A[0-4])\s+(?:sheet|scale|level|floor|plan|title|section|layout|drawing|مخطط|لوحة|مقياس|مسقط|الطابق)/iu.test(
      s,
    )
  )
    return "sheet";
  if (
    /^(?:project\s+(?:name|title|no\.?)|اسم المشروع|عنوان المشروع|revision|إصدار|رقم الإصدار|تاريخ الإصدار)\s*[:=]/iu.test(
      s,
    )
  )
    return "note";
  if (
    /^(?:A[0-4](?:\s*(?:landscape|portrait|عرضي|طولي|\(?\d+\s*[x×]\s*\d+\s*(?:mm)?\)?))?|(?:sheet|paper)\s+size\b.*|حجم (?:الورقة|اللوحة).*|(?:drawing|sheet)\s+(?:title|number|no\.?).*|عنوان (?:اللوحة|المخطط).*|[A-Z]{1,5}[-_]\d{2,5}(?:\s*[-:–]\s*.+)?)$/iu.test(
      s,
    )
  )
    return "sheet";
  if (
    /^(?:(?:project|client|consultant|drawn by|checked by|approved by|date|discipline|المشروع|اسم المشروع|المالك|الاستشاري|التاريخ|التخصص)\s*[:=]|(?:general|reinforcement|rebar|technical)\s+notes?\b|ملاحظات (?:التسليح|عامة)|(?:\d+\s*)?[Ø⌀Φ]\s*\d+\s*@|(?:architectural|structural|electrical|mechanical|plumbing|foundation|ground floor|roof|floor)\s+(?:layout|plan|drawing)\b|(?:المخطط|المسقط)\s+(?:المعماري|الانشائي|الإنشائي|الأفقي|الكهربائي))/iu.test(
      s,
    )
  )
    return "note";
  return null;
}
export function information(raw: string): Kind {
  const s = numbers(raw).trim().replaceAll("−", "-");
  const meta = annotation(s);
  if (meta) return meta;
  if (
    /^(?:scale\b|مقياس|N\.?\s*T\.?\s*S\.?$|not to scale|بدون مقياس|\d+(?:\.\d+)?\s*:\s*\d+(?:\.\d+)?$)/iu.test(
      s,
    )
  )
    return "scale";
  if (/^(?:revision\b|rev\b|مراجعة|اصدار|إصدار|التعديل)/iu.test(s))
    return "revision";
  if (
    /^(?:drawing\s*(?:no|number|#)|sheet\b|لوحة|رقم اللوحة|رقم المخطط|[A-Z]{1,5}[-_]\d{2,5}[A-Z]?$)/iu.test(
      s,
    )
  )
    return "sheet";
  if (
    /^(?:(?:concrete|steel|خرسانة|حديد)\s*)?(?:grade\s*[:=]?\s*)?(?:C\s*\d{2,3}(?:\/\d+)?|B\d{3}[A-Z]?|S\d{3}[A-Z]*|fy\s*=?\s*\d+|f['’]?c\s*=?\s*\d+)(?:\s*MPa)?$/iu.test(
      s,
    )
  )
    return "grade";
  if (/^(?:grid|axis|axes)\b|^(?:محور|المحاور|محاور)/iu.test(s)) return "axis";
  if (
    /^(?:FFL|RL|EL|level|elevation|floor|storey)\b|^(?:منسوب|المنسوب|طابق|الطابق|[±+]\s*\d)/iu.test(
      s,
    )
  )
    return "level";
  if (
    /^(?:material|specification|grade|ASTM|IQS)\s*[:=\s]|^(?:مادة|المادة|المواصفة|صنف|رتبة|م\.ق\.ع)/iu.test(
      s,
    )
  )
    return "material";
  if (
    /^(?:[\p{L}]{1,6}[-_]?\d{0,4})\s*(?:→|\s[-–]\s|[:=])\s*[\p{L}][\p{L} ]+$/u.test(
      s,
    ) &&
    !/^(?:type|tag|mark|رمز العنصر|نوع|الوصف)\s*[:=]/iu.test(s)
  )
    return "legend";
  if (
    /^(?:legend|key to symbols|symbols)\b|^(?:مفتاح|دليل الرموز|الرموز)/iu.test(
      s,
    )
  )
    return "legend";
  if (/^(?:جدول|كشف)|\bschedule\s*$|^(?:schedule|table)\b/iu.test(s))
    return "schedule";
  if (
    /^(?:room|zone|kitchen|bedroom|living room|office|bathroom|lobby|corridor|hall|parking|garage|store room)\b|^(?:غرفة|غرفه|منطقة|صالة|مطبخ|حمام|ممر|مكتب|مخزن|قاعة|ردهة)/iu.test(
      s,
    )
  )
    return "space";
  if (
    /^(?:plan|detail|section|مقطع|مسقط|تفصيل|title)\s*[:#]?\s*[\p{L}\d._-]+$/iu.test(
      s,
    )
  )
    return "note";
  if (
    /^(?:general notes?|note|typical|all|refer to|provide|see detail)\b|^(?:ملاحظ|جميع|كافة|كل |يراعى|حسب |راجع )/iu.test(
      s,
    )
  )
    return "note";
  if (
    /^(?:concrete|cement|gypsum|rebar|steel|sand|gravel|خرسانة|حديد|سمنت|جبس|رمل|حصى)$/iu.test(
      s,
    )
  )
    return "material";
  if (
    /^(?:(?:count|quantity|qty|عدد|العدد|الكمية)\s*[:=]?\s*)?\d+(?:\.\d+)?\s*(?:pcs|nos\.?|قطع|قطعة|kg|طن|كغم)?$/iu.test(
      s,
    )
  )
    return "quantity";
  if (
    /^(?:(?:length|height|width|depth|diameter|thickness|طول|عرض|ارتفاع|سمك|سماكة|قطر|عمق|[LWH])\s*[:=]\s*)?(?:[Ø⌀Φ±+-]\s*)?[\d.\/]+(?:\s*(?:mm|cm|m|ft|in|م|مم|ملم|سم|°)[²³]?)?(?:\s*[×x*]\s*[\d.\/]+\s*(?:mm|cm|m|م|مم|ملم|سم)?)*$/iu.test(
      s,
    )
  )
    return "dimension";
  return "unknown";
}
export function nonElement(e: Element) {
  const tag = e.tag_or_name ?? "",
    type = e.element_type ?? "";
  const k = information(tag || type);
  if (
    [tag, type].some((x) => annotation(x)) &&
    !e.field_evidence.some((f) => f.field === "tag_or_name_header")
  )
    return true;
  const named =
    type &&
    information(type) === "unknown" &&
    !/^(?:concrete|steel|خرسانة|حديد|sheet|رقم)$/iu.test(type);
  if (k === "grade" || k === "sheet") {
    // A schedule can explicitly use a grade-like token as an actual mark.
    return (
      !named ||
      !e.field_evidence.some(
        (f) => f.field === "element_type" && f.quote && f.method === "written",
      )
    );
  }
  if (k !== "unknown") return true;
  return (
    !!type &&
    [
      "scale",
      "sheet",
      "revision",
      "space",
      "note",
      "legend",
      "axis",
      "level",
      "grade",
      "material",
    ].includes(information(type))
  );
}
