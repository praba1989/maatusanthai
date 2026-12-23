/**
 * Public business details. Fill these in before the site goes live; none of them are secret.
 * While a value is null, the pages show a clear "to be added" note and search engines stay blocked.
 */
export interface Business {
  legalName: string | null;
  address: string | null;
  email: string | null;
  phone: string | null;
  grievanceOfficer: string | null;
  /** Google Play page of the app. Null: the buttons say "coming soon". */
  playStoreUrl: string | null;
  /** Date of the legal text, YYYY-MM-DD, set after the lawyer has checked it. */
  legalCheckedOn: string | null;
}

export const business: Business = {
  legalName: 'MaatuSanthai',
  address: 'Chennai',
  email: 'kousalyasa94@gmail.com',
  phone: '+91 96266 64353',
  grievanceOfficer: null,
  playStoreUrl: null,
  legalCheckedOn: null,
};

const required = ['legalName', 'address', 'email', 'grievanceOfficer', 'legalCheckedOn'] as const;
export const missingDetails: readonly string[] = required.filter((key) => !business[key]);
