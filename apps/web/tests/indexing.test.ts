import { describe, expect, it } from 'vitest';
import { business, hiddenPages, missingDetails } from '../src/business.ts';

describe('what search engines may list', () => {
  it('has the business details that must be public first', () => {
    expect(missingDetails).toEqual([]);
    expect(business.grievanceOfficer).toBeTruthy();
  });

  it('keeps the legal pages out until the lawyer has checked them', () => {
    expect(hiddenPages({ legalCheckedOn: null })).toEqual(['privacy', 'terms', 'delete-account']);
    expect(hiddenPages({ legalCheckedOn: '2027-01-10' })).toEqual([]);
  });
});
