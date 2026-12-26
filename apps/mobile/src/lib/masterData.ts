import { useQuery } from '@tanstack/react-query';

import { useI18n } from '../i18n';
import { api, unwrap, type Schemas } from './api';
import { loadJson, saveJson } from './storage';

type MasterData = Schemas['MasterDataOut'];

const KEY = 'master-data';
const isMasterData = (value: unknown): value is MasterData =>
  typeof value === 'object' && value !== null && 'animal_types' in value && Array.isArray(value.animal_types) && 'rejection_reasons' in value && Array.isArray(value.rejection_reasons);

/** The last answer is kept on the phone, so a post can be started without internet. */
async function loadMasterData(): Promise<MasterData> {
  try {
    const fresh = await unwrap(api.GET('/master-data'));
    await saveJson(KEY, fresh);
    return fresh;
  } catch (failure) {
    const saved = await loadJson(KEY, isMasterData);
    if (saved) return saved;
    throw failure;
  }
}

/** Animal types, breeds, rejection reasons, and whether videos are allowed. Asked again after ten minutes, so an admin's change arrives soon. */
export function useMasterData() {
  const { language } = useI18n();
  const query = useQuery({
    queryKey: ['master-data'],
    queryFn: loadMasterData,
    staleTime: 10 * 60 * 1000,
    gcTime: Infinity,
  });
  const data: MasterData | undefined = query.data;
  const types = data?.animal_types ?? [];
  const name = (item: { name_en: string; name_ta: string }) => (language === 'ta' ? item.name_ta : item.name_en);
  return {
    query,
    types,
    videosOn: data?.videos_on ?? true, // a copy saved by an older version of the app does not say it
    declarationVersion: data?.declaration_version ?? '',
    typeById: (id: number | null) => types.find((t) => t.id === id),
    typeName: (id: number | null) => {
      const type = types.find((t) => t.id === id);
      return type ? name(type) : '';
    },
    breedName: (id: number | null) => {
      if (id === null) return null;
      for (const type of types) {
        const breed = type.breeds.find((b) => b.id === id);
        if (breed) return name(breed);
      }
      return null;
    },
    reasonText: (code: string | null) => {
      const reason = data?.rejection_reasons.find((r) => r.code === code);
      return reason ? (language === 'ta' ? reason.text_ta : reason.text_en) : '';
    },
  };
}
