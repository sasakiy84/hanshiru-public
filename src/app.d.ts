import type { Locale } from "$lib/i18n/locales";
import type { CurrentUser } from "$lib/types/domain";

declare global {
  namespace App {
    interface Locals {
      currentUser: CurrentUser | null;
      locale: Locale;
      messages: import("$lib/i18n/messages").MessageBundle;
      activityEvent?: {
        eventCode: import("$lib/types/domain").ActivityEventCode;
        actor: CurrentUser;
      };
    }

    interface PageData {
      currentUser: CurrentUser | null;
      locale: Locale;
      messages: import("$lib/i18n/messages").MessageBundle;
    }

    interface PageState {
      completedImportSaveKey?: string;
    }
  }
}

export {};
