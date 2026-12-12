// Langfuse tracing setup. Import this first. Reads LANGFUSE_PUBLIC_KEY, LANGFUSE_SECRET_KEY, LANGFUSE_BASE_URL from .env.
import 'dotenv/config'
import { NodeSDK } from '@opentelemetry/sdk-node'
import { LangfuseSpanProcessor } from '@langfuse/otel'
import { LangfuseClient } from '@langfuse/client'

/** Privacy: mask dates of birth, spoken dates, IBANs and full meter numbers before anything leaves the machine. */
export function maskText(t) {
  return t
    .replace(/\b[A-Z]{2}\d{2}(?:\s?\d{4}){3,6}\b/g, '[IBAN]')
    .replace(/\b1\s?[A-Z]{3}\s?(?:\d{3,4}\s?){2,4}\d{2,6}\b/g, '[METER-NO]')
    .replace(/\b(?:eleventh|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|twelfth|\d{1,2}(?:st|nd|rd|th)?)\s+(?:of\s+)?(?:the\s+)?(?:January|February|March|April|May|June|July|August|September|October|November|December|second|first|third)\b[^.?!]{0,40}(?:nineteen|twenty|19|20)[^.?!]{0,20}/gi, '[DATE]')
    .replace(/\b(?:nineteen|twenty)\s+(?:forty|fifty|sixty|seventy|eighty|ninety|oh)[- ]\w+\b/gi, '[YEAR]')
}
const mask = ({ data }) => (typeof data === 'string' ? maskText(data) : data && typeof data === 'object' ? JSON.parse(maskText(JSON.stringify(data))) : data)

export const hasKeys = Boolean(process.env.LANGFUSE_PUBLIC_KEY && process.env.LANGFUSE_SECRET_KEY)
export const sdk = new NodeSDK({ spanProcessors: [new LangfuseSpanProcessor({ mask })] })
if (hasKeys) sdk.start()
export const langfuse = new LangfuseClient()
export const baseUrl = process.env.LANGFUSE_BASE_URL || 'https://cloud.langfuse.com'
