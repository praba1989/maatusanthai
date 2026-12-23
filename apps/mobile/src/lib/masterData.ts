import { useQuery } from '@tanstack/react-query';

import { useI18n } from '../i18n';
import { api, unwrap, type Schemas } from './api';

type MasterData = Schemas['MasterDataOut'];

/** Animal types, breeds and rejection reasons. Cached for a day; they rarely change. */
export function useMasterData() {
  const { language } = useI18n();
  const query = useQuery({
    queryKey: ['master-data'],
    queryFn: () => unwrap(api.GET('/master-data')),
    staleTime: 24 * 60 * 60 * 1000,
    gcTime: Infinity,
  });
  const data: MasterData | undefined = query.data;
  const types = data?.animal_types ?? [];
  const name = (item: { name_en: string; name_ta: string }) => (language === 'ta' ? item.name_ta : item.name_en);
  return {
    query,
    types,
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
