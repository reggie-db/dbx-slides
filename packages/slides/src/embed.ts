// Messages between an embedding page and the viewer or editor frame. Browser-safe: Zod only.
import { z } from 'zod';

const cssValue = z.string().trim().min(1).max(300);

/**
 * Appearance the host hands to the chrome around the slides. Slides keep the deck's own theme.
 * Values are resolved CSS: a `var()` of the host page does not exist inside the frame.
 */
export const SlidesThemeTokensSchema = z.object({
  fontFamily: cssValue.optional().describe('Text, controls and notifications'),
  headingFontFamily: cssValue.optional().describe('Titles (default: fontFamily)'),
  monoFontFamily: cssValue.optional().describe('Code and identifiers'),
  fontStylesheets: z
    .array(z.string().min(1).max(2000))
    .max(8)
    .optional()
    .describe('Absolute or root-relative stylesheets that declare the font faces named above'),
  radius: cssValue.optional().describe('Corner of buttons, fields and notifications, such as 8px'),
  background: cssValue.optional(),
  foreground: cssValue.optional().describe('Body text and enabled menu and toolbar controls'),
  muted: cssValue.optional().describe('Ground of a hovered control'),
  mutedForeground: cssValue.optional().describe('Secondary text and icons'),
  border: cssValue.optional(),
  primary: cssValue.optional().describe('Filled buttons'),
  primaryForeground: cssValue.optional(),
  notificationBackground: cssValue.optional(),
  notificationForeground: cssValue.optional(),
  notificationBorder: cssValue.optional(),
  errorBackground: cssValue.optional().describe('Error notifications'),
  errorForeground: cssValue.optional(),
});
export type SlidesThemeTokens = z.infer<typeof SlidesThemeTokensSchema>;

/** Each message replaces the previous tokens. Leaving `tokens` out restores the built-in look. */
export const SlidesThemeMessageSchema = z.object({
  type: z.literal('dbx-slides:theme'),
  theme: z.enum(['light', 'dark']),
  tokens: SlidesThemeTokensSchema.optional(),
});
export type SlidesThemeMessage = z.infer<typeof SlidesThemeMessageSchema>;

/** `host` sends notifications to the parent instead of drawing them. The default is `native`. */
export const SlidesNotificationModeMessageSchema = z.object({
  type: z.literal('dbx-slides:notifications'),
  mode: z.enum(['native', 'host']),
});
export type SlidesNotificationModeMessage = z.infer<typeof SlidesNotificationModeMessageSchema>;

/** The person used a notification the host drew. */
export const SlidesNotificationResponseSchema = z.object({
  type: z.literal('dbx-slides:notification-response'),
  id: z.string().min(1),
  response: z.enum(['action', 'dismiss']),
});
export type SlidesNotificationResponse = z.infer<typeof SlidesNotificationResponseSchema>;

/** Frame to host. A repeated id updates that notification, such as working to success. */
export const SlidesNotificationSchema = z.object({
  type: z.literal('dbx-slides:notification'),
  id: z.string().min(1),
  status: z.enum(['info', 'working', 'success', 'error']),
  text: z.string(),
  actionLabel: z.string().optional(),
  persistent: z.boolean().describe('Keep it until it is updated or dismissed'),
});
export type SlidesNotification = z.infer<typeof SlidesNotificationSchema>;

/** Frame to host. The notification no longer applies. */
export const SlidesNotificationDismissSchema = z.object({
  type: z.literal('dbx-slides:notification-dismiss'),
  id: z.string().min(1),
});
export type SlidesNotificationDismiss = z.infer<typeof SlidesNotificationDismissSchema>;

/** Everything a frame sends a host about notifications. */
export const SlidesNotificationEventSchema = z.discriminatedUnion('type', [
  SlidesNotificationSchema,
  SlidesNotificationDismissSchema,
]);
export type SlidesNotificationEvent = z.infer<typeof SlidesNotificationEventSchema>;
