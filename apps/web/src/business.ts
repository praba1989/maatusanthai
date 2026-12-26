/**
 * Public business details. Fill these in before the site goes live; none of them are secret.
 * While a value is null, the pages show a clear "to be added" note. Search engines stay blocked until the
 * required ones are filled in, and stay away from the legal pages until the lawyer's check has a date.
 */
export interface Business {
  legalName: string | null;
  /** The person to contact, shown on the contact and legal pages. Null: the line is left out. */
  contactPerson: string | null;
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
  contactPerson: 'Hemapriya P',
  address: 'Tirupathur, Tamil Nadu 635602',
  email: 'support@maatusanthai.com',
  phone: null,
  grievanceOfficer: 'Hemapriya P',
  playStoreUrl: null,
  legalCheckedOn: null,
};

const required = ['legalName', 'address', 'email', 'grievanceOfficer'] as const;
export const missingDetails: readonly string[] = required.filter((key) => !business[key]);

/** Pages search engines must not list yet: the legal text, until a lawyer has checked it. */
export const hiddenPages = (details: Pick<Business, 'legalCheckedOn'>): readonly string[] =>
  details.legalCheckedOn ? [] : ['privacy', 'terms', 'delete-account'];
