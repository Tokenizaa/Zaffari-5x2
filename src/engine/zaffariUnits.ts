import type { CommercialFormat, DayType, Unit, UnitOperatingHour } from '../types/smartshift';

interface RawZaffariStore {
  internalCode: string;
  name: string;
  commercialFormat: CommercialFormat;
  brandGroup: 'Zaffari/Bourbon' | 'Cestto';
  city: string;
  state: string;
  regionGroup: string;
  monSatOpen: string;
  monSatClose: string;
  monSatClosesNextDay: boolean;
  sunOpen: string;
  sunClose: string;
  holidaySameAsSunday: boolean;
}

export const ZAFFARI_SOURCE_URL = 'https://www.grupozaffari.com.br/lojas/';
export const ZAFFARI_CONSULTED_AT = '2026-11-27';

const RAW_ZAFFARI_STORES: RawZaffariStore[] = [
  // Porto Alegre — RS (30)
  { internalCode: 'ZAF-POA-001', name: 'Hiper Zaffari Jardim Botânico', commercialFormat: 'Hipermercado', brandGroup: 'Zaffari/Bourbon', city: 'Porto Alegre', state: 'RS', regionGroup: 'Porto Alegre — RS', monSatOpen: '07:30', monSatClose: '22:30', monSatClosesNextDay: false, sunOpen: '07:30', sunClose: '22:00', holidaySameAsSunday: true },
  { internalCode: 'ZAF-POA-002', name: 'Zaffari Moinhos', commercialFormat: 'Supermercado', brandGroup: 'Zaffari/Bourbon', city: 'Porto Alegre', state: 'RS', regionGroup: 'Porto Alegre — RS', monSatOpen: '07:30', monSatClose: '22:00', monSatClosesNextDay: false, sunOpen: '08:00', sunClose: '21:00', holidaySameAsSunday: true },
  { internalCode: 'ZAF-POA-003', name: 'Zaffari Carlos Gomes', commercialFormat: 'Supermercado', brandGroup: 'Zaffari/Bourbon', city: 'Porto Alegre', state: 'RS', regionGroup: 'Porto Alegre — RS', monSatOpen: '07:30', monSatClose: '22:00', monSatClosesNextDay: false, sunOpen: '08:00', sunClose: '21:00', holidaySameAsSunday: true },
  { internalCode: 'ZAF-POA-004', name: 'Zaffari Lucas de Oliveira', commercialFormat: 'Supermercado', brandGroup: 'Zaffari/Bourbon', city: 'Porto Alegre', state: 'RS', regionGroup: 'Porto Alegre — RS', monSatOpen: '07:30', monSatClose: '22:00', monSatClosesNextDay: false, sunOpen: '08:00', sunClose: '21:00', holidaySameAsSunday: true },
  { internalCode: 'ZAF-POA-005', name: 'Zaffari Teresópolis', commercialFormat: 'Supermercado', brandGroup: 'Zaffari/Bourbon', city: 'Porto Alegre', state: 'RS', regionGroup: 'Porto Alegre — RS', monSatOpen: '07:30', monSatClose: '22:00', monSatClosesNextDay: false, sunOpen: '08:00', sunClose: '21:00', holidaySameAsSunday: true },
  { internalCode: 'ZAF-POA-006', name: 'Zaffari Lindóia', commercialFormat: 'Supermercado', brandGroup: 'Zaffari/Bourbon', city: 'Porto Alegre', state: 'RS', regionGroup: 'Porto Alegre — RS', monSatOpen: '07:30', monSatClose: '22:00', monSatClosesNextDay: false, sunOpen: '08:00', sunClose: '21:00', holidaySameAsSunday: true },
  { internalCode: 'ZAF-POA-007', name: 'Hiper Zaffari Wallig', commercialFormat: 'Hipermercado', brandGroup: 'Zaffari/Bourbon', city: 'Porto Alegre', state: 'RS', regionGroup: 'Porto Alegre — RS', monSatOpen: '07:30', monSatClose: '23:00', monSatClosesNextDay: false, sunOpen: '07:30', sunClose: '22:00', holidaySameAsSunday: true },
  { internalCode: 'ZAF-POA-008', name: 'Hiper Bourbon Assis Brasil', commercialFormat: 'Hipermercado', brandGroup: 'Zaffari/Bourbon', city: 'Porto Alegre', state: 'RS', regionGroup: 'Porto Alegre — RS', monSatOpen: '07:30', monSatClose: '23:00', monSatClosesNextDay: false, sunOpen: '07:30', sunClose: '22:00', holidaySameAsSunday: true },
  { internalCode: 'ZAF-POA-009', name: 'Hiper Bourbon Ipiranga', commercialFormat: 'Hipermercado', brandGroup: 'Zaffari/Bourbon', city: 'Porto Alegre', state: 'RS', regionGroup: 'Porto Alegre — RS', monSatOpen: '07:30', monSatClose: '00:00', monSatClosesNextDay: true, sunOpen: '07:30', sunClose: '22:00', holidaySameAsSunday: true },
  { internalCode: 'ZAF-POA-010', name: 'Hiper Bourbon Country', commercialFormat: 'Hipermercado', brandGroup: 'Zaffari/Bourbon', city: 'Porto Alegre', state: 'RS', regionGroup: 'Porto Alegre — RS', monSatOpen: '07:30', monSatClose: '00:00', monSatClosesNextDay: true, sunOpen: '07:30', sunClose: '22:00', holidaySameAsSunday: true },
  { internalCode: 'ZAF-POA-011', name: 'Zaffari Total', commercialFormat: 'Supermercado', brandGroup: 'Zaffari/Bourbon', city: 'Porto Alegre', state: 'RS', regionGroup: 'Porto Alegre — RS', monSatOpen: '07:30', monSatClose: '22:00', monSatClosesNextDay: false, sunOpen: '08:00', sunClose: '21:00', holidaySameAsSunday: true },
  { internalCode: 'ZAF-POA-012', name: 'Zaffari Protásio Alves', commercialFormat: 'Supermercado', brandGroup: 'Zaffari/Bourbon', city: 'Porto Alegre', state: 'RS', regionGroup: 'Porto Alegre — RS', monSatOpen: '07:30', monSatClose: '22:00', monSatClosesNextDay: false, sunOpen: '08:00', sunClose: '21:00', holidaySameAsSunday: true },
  { internalCode: 'ZAF-POA-013', name: 'Hiper Zaffari Otto Niemeyer', commercialFormat: 'Hipermercado', brandGroup: 'Zaffari/Bourbon', city: 'Porto Alegre', state: 'RS', regionGroup: 'Porto Alegre — RS', monSatOpen: '07:30', monSatClose: '23:00', monSatClosesNextDay: false, sunOpen: '07:30', sunClose: '22:00', holidaySameAsSunday: true },
  { internalCode: 'ZAF-POA-014', name: 'Zaffari Menino Deus', commercialFormat: 'Supermercado', brandGroup: 'Zaffari/Bourbon', city: 'Porto Alegre', state: 'RS', regionGroup: 'Porto Alegre — RS', monSatOpen: '07:30', monSatClose: '22:30', monSatClosesNextDay: false, sunOpen: '07:30', sunClose: '22:00', holidaySameAsSunday: true },
  { internalCode: 'ZAF-POA-015', name: 'Zaffari Marechal Floriano', commercialFormat: 'Supermercado', brandGroup: 'Zaffari/Bourbon', city: 'Porto Alegre', state: 'RS', regionGroup: 'Porto Alegre — RS', monSatOpen: '07:30', monSatClose: '21:30', monSatClosesNextDay: false, sunOpen: '08:00', sunClose: '20:30', holidaySameAsSunday: true },
  { internalCode: 'ZAF-POA-016', name: 'Zaffari Lima e Silva', commercialFormat: 'Supermercado', brandGroup: 'Zaffari/Bourbon', city: 'Porto Alegre', state: 'RS', regionGroup: 'Porto Alegre — RS', monSatOpen: '07:30', monSatClose: '22:00', monSatClosesNextDay: false, sunOpen: '08:00', sunClose: '21:00', holidaySameAsSunday: true },
  { internalCode: 'ZAF-POA-017', name: 'Hiper Zaffari Ipiranga', commercialFormat: 'Hipermercado', brandGroup: 'Zaffari/Bourbon', city: 'Porto Alegre', state: 'RS', regionGroup: 'Porto Alegre — RS', monSatOpen: '07:30', monSatClose: '23:00', monSatClosesNextDay: false, sunOpen: '07:30', sunClose: '22:00', holidaySameAsSunday: true },
  { internalCode: 'ZAF-POA-018', name: 'Zaffari Ipanema', commercialFormat: 'Supermercado', brandGroup: 'Zaffari/Bourbon', city: 'Porto Alegre', state: 'RS', regionGroup: 'Porto Alegre — RS', monSatOpen: '07:30', monSatClose: '22:00', monSatClosesNextDay: false, sunOpen: '08:00', sunClose: '21:00', holidaySameAsSunday: true },
  { internalCode: 'ZAF-POA-019', name: 'Hiper Zaffari Higienópolis', commercialFormat: 'Hipermercado', brandGroup: 'Zaffari/Bourbon', city: 'Porto Alegre', state: 'RS', regionGroup: 'Porto Alegre — RS', monSatOpen: '07:30', monSatClose: '00:00', monSatClosesNextDay: true, sunOpen: '07:30', sunClose: '22:00', holidaySameAsSunday: true },
  { internalCode: 'ZAF-POA-020', name: 'Zaffari Fernando Machado', commercialFormat: 'Supermercado', brandGroup: 'Zaffari/Bourbon', city: 'Porto Alegre', state: 'RS', regionGroup: 'Porto Alegre — RS', monSatOpen: '07:30', monSatClose: '22:00', monSatClosesNextDay: false, sunOpen: '08:00', sunClose: '21:00', holidaySameAsSunday: true },
  { internalCode: 'ZAF-POA-021', name: 'Zaffari Fernandes Vieira', commercialFormat: 'Supermercado', brandGroup: 'Zaffari/Bourbon', city: 'Porto Alegre', state: 'RS', regionGroup: 'Porto Alegre — RS', monSatOpen: '07:30', monSatClose: '22:00', monSatClosesNextDay: false, sunOpen: '08:00', sunClose: '21:00', holidaySameAsSunday: true },
  { internalCode: 'ZAF-POA-022', name: 'Hiper Zaffari Cristóvão Colombo', commercialFormat: 'Hipermercado', brandGroup: 'Zaffari/Bourbon', city: 'Porto Alegre', state: 'RS', regionGroup: 'Porto Alegre — RS', monSatOpen: '07:30', monSatClose: '22:00', monSatClosesNextDay: false, sunOpen: '08:00', sunClose: '21:00', holidaySameAsSunday: true },
  { internalCode: 'ZAF-POA-023', name: 'Hiper Zaffari Centerlar', commercialFormat: 'Hipermercado', brandGroup: 'Zaffari/Bourbon', city: 'Porto Alegre', state: 'RS', regionGroup: 'Porto Alegre — RS', monSatOpen: '07:30', monSatClose: '22:30', monSatClosesNextDay: false, sunOpen: '07:30', sunClose: '22:00', holidaySameAsSunday: true },
  { internalCode: 'ZAF-POA-024', name: 'Hiper Zaffari Cavalhada', commercialFormat: 'Hipermercado', brandGroup: 'Zaffari/Bourbon', city: 'Porto Alegre', state: 'RS', regionGroup: 'Porto Alegre — RS', monSatOpen: '07:30', monSatClose: '22:30', monSatClosesNextDay: false, sunOpen: '07:30', sunClose: '22:00', holidaySameAsSunday: true },
  { internalCode: 'ZAF-POA-025', name: 'Zaffari Cabral', commercialFormat: 'Supermercado', brandGroup: 'Zaffari/Bourbon', city: 'Porto Alegre', state: 'RS', regionGroup: 'Porto Alegre — RS', monSatOpen: '07:30', monSatClose: '22:00', monSatClosesNextDay: false, sunOpen: '08:00', sunClose: '21:00', holidaySameAsSunday: true },
  { internalCode: 'ZAF-POA-026', name: 'Zaffari Boulevard', commercialFormat: 'Supermercado', brandGroup: 'Zaffari/Bourbon', city: 'Porto Alegre', state: 'RS', regionGroup: 'Porto Alegre — RS', monSatOpen: '07:30', monSatClose: '22:00', monSatClosesNextDay: false, sunOpen: '08:00', sunClose: '21:00', holidaySameAsSunday: true },
  { internalCode: 'ZAF-POA-027', name: 'Zaffari Bordini', commercialFormat: 'Supermercado', brandGroup: 'Zaffari/Bourbon', city: 'Porto Alegre', state: 'RS', regionGroup: 'Porto Alegre — RS', monSatOpen: '07:30', monSatClose: '22:00', monSatClosesNextDay: false, sunOpen: '08:00', sunClose: '21:00', holidaySameAsSunday: true },
  { internalCode: 'ZAF-POA-028', name: 'Zaffari Anita Garibaldi', commercialFormat: 'Supermercado', brandGroup: 'Zaffari/Bourbon', city: 'Porto Alegre', state: 'RS', regionGroup: 'Porto Alegre — RS', monSatOpen: '07:30', monSatClose: '21:30', monSatClosesNextDay: false, sunOpen: '08:00', sunClose: '20:00', holidaySameAsSunday: true },
  { internalCode: 'ZAF-POA-029', name: 'Zaffari Rua da Praia', commercialFormat: 'Supermercado', brandGroup: 'Zaffari/Bourbon', city: 'Porto Alegre', state: 'RS', regionGroup: 'Porto Alegre — RS', monSatOpen: '07:30', monSatClose: '21:30', monSatClosesNextDay: false, sunOpen: '08:00', sunClose: '21:00', holidaySameAsSunday: true },
  { internalCode: 'ZAF-POA-030', name: 'Zaffari Hípica', commercialFormat: 'Supermercado', brandGroup: 'Zaffari/Bourbon', city: 'Porto Alegre', state: 'RS', regionGroup: 'Porto Alegre — RS', monSatOpen: '07:30', monSatClose: '22:00', monSatClosesNextDay: false, sunOpen: '08:00', sunClose: '21:00', holidaySameAsSunday: true },
  // Região Metropolitana — RS (4)
  { internalCode: 'ZAF-RM-001', name: 'Hiper Zaffari ParkShopping', commercialFormat: 'Hipermercado', brandGroup: 'Zaffari/Bourbon', city: 'Canoas', state: 'RS', regionGroup: 'Região Metropolitana — RS', monSatOpen: '08:00', monSatClose: '22:00', monSatClosesNextDay: false, sunOpen: '08:00', sunClose: '21:00', holidaySameAsSunday: true },
  { internalCode: 'ZAF-RM-002', name: 'Hiper Bourbon Canoas', commercialFormat: 'Hipermercado', brandGroup: 'Zaffari/Bourbon', city: 'Canoas', state: 'RS', regionGroup: 'Região Metropolitana — RS', monSatOpen: '07:30', monSatClose: '22:30', monSatClosesNextDay: false, sunOpen: '08:00', sunClose: '22:00', holidaySameAsSunday: true },
  { internalCode: 'ZAF-RM-003', name: 'Hiper Bourbon São Leopoldo', commercialFormat: 'Hipermercado', brandGroup: 'Zaffari/Bourbon', city: 'São Leopoldo', state: 'RS', regionGroup: 'Região Metropolitana — RS', monSatOpen: '07:30', monSatClose: '22:00', monSatClosesNextDay: false, sunOpen: '08:00', sunClose: '21:00', holidaySameAsSunday: true },
  { internalCode: 'ZAF-RM-004', name: 'Hiper Bourbon Novo Hamburgo', commercialFormat: 'Hipermercado', brandGroup: 'Zaffari/Bourbon', city: 'Novo Hamburgo', state: 'RS', regionGroup: 'Região Metropolitana — RS', monSatOpen: '07:30', monSatClose: '22:30', monSatClosesNextDay: false, sunOpen: '08:00', sunClose: '21:00', holidaySameAsSunday: true },
  // Serra Gaúcha — RS (6)
  { internalCode: 'ZAF-SER-001', name: 'Zaffari Passo Fundo', commercialFormat: 'Supermercado', brandGroup: 'Zaffari/Bourbon', city: 'Passo Fundo', state: 'RS', regionGroup: 'Serra Gaúcha — RS', monSatOpen: '07:30', monSatClose: '21:30', monSatClosesNextDay: false, sunOpen: '08:00', sunClose: '21:00', holidaySameAsSunday: true },
  { internalCode: 'ZAF-SER-002', name: 'Hiper Bourbon Passo Fundo', commercialFormat: 'Hipermercado', brandGroup: 'Zaffari/Bourbon', city: 'Passo Fundo', state: 'RS', regionGroup: 'Serra Gaúcha — RS', monSatOpen: '08:00', monSatClose: '22:00', monSatClosesNextDay: false, sunOpen: '08:00', sunClose: '21:00', holidaySameAsSunday: true },
  { internalCode: 'ZAF-SER-003', name: 'Zaffari Caxias San Pellegrino', commercialFormat: 'Supermercado', brandGroup: 'Zaffari/Bourbon', city: 'Caxias do Sul', state: 'RS', regionGroup: 'Serra Gaúcha — RS', monSatOpen: '08:00', monSatClose: '22:00', monSatClosesNextDay: false, sunOpen: '08:00', sunClose: '21:00', holidaySameAsSunday: true },
  { internalCode: 'ZAF-SER-004', name: 'Zaffari Caxias Sinimbu', commercialFormat: 'Supermercado', brandGroup: 'Zaffari/Bourbon', city: 'Caxias do Sul', state: 'RS', regionGroup: 'Serra Gaúcha — RS', monSatOpen: '07:30', monSatClose: '21:30', monSatClosesNextDay: false, sunOpen: '08:00', sunClose: '21:00', holidaySameAsSunday: true },
  { internalCode: 'ZAF-SER-005', name: 'Zaffari Caxias Exposição', commercialFormat: 'Supermercado', brandGroup: 'Zaffari/Bourbon', city: 'Caxias do Sul', state: 'RS', regionGroup: 'Serra Gaúcha — RS', monSatOpen: '07:30', monSatClose: '21:30', monSatClosesNextDay: false, sunOpen: '08:00', sunClose: '21:00', holidaySameAsSunday: true },
  { internalCode: 'ZAF-SER-006', name: 'Hiper Zaffari Caxias Centro', commercialFormat: 'Hipermercado', brandGroup: 'Zaffari/Bourbon', city: 'Caxias do Sul', state: 'RS', regionGroup: 'Serra Gaúcha — RS', monSatOpen: '07:30', monSatClose: '22:00', monSatClosesNextDay: false, sunOpen: '08:00', sunClose: '21:00', holidaySameAsSunday: true },
  // São Paulo — SP (2)
  { internalCode: 'ZAF-SP-001', name: 'Hiper Zaffari São Paulo', commercialFormat: 'Hipermercado', brandGroup: 'Zaffari/Bourbon', city: 'São Paulo', state: 'SP', regionGroup: 'São Paulo — SP', monSatOpen: '07:30', monSatClose: '23:00', monSatClosesNextDay: false, sunOpen: '07:30', sunClose: '22:00', holidaySameAsSunday: true },
  { internalCode: 'ZAF-SP-002', name: 'Hiper Zaffari Morumbi Town', commercialFormat: 'Hipermercado', brandGroup: 'Zaffari/Bourbon', city: 'São Paulo', state: 'SP', regionGroup: 'São Paulo — SP', monSatOpen: '07:00', monSatClose: '23:00', monSatClosesNextDay: false, sunOpen: '07:00', sunClose: '22:00', holidaySameAsSunday: true },
  // Cestto Atacadista (5)
  { internalCode: 'CST-SP-001', name: 'Cestto Taboão da Serra', commercialFormat: 'Atacadista', brandGroup: 'Cestto', city: 'Taboão da Serra', state: 'SP', regionGroup: 'Cestto Atacadista', monSatOpen: '07:00', monSatClose: '22:00', monSatClosesNextDay: false, sunOpen: '08:00', sunClose: '20:00', holidaySameAsSunday: false },
  { internalCode: 'CST-RS-001', name: 'Cestto Wenceslau', commercialFormat: 'Atacadista', brandGroup: 'Cestto', city: 'Porto Alegre', state: 'RS', regionGroup: 'Cestto Atacadista', monSatOpen: '07:00', monSatClose: '23:00', monSatClosesNextDay: false, sunOpen: '07:30', sunClose: '22:00', holidaySameAsSunday: false },
  { internalCode: 'CST-RS-002', name: 'Cestto Gravataí', commercialFormat: 'Atacadista', brandGroup: 'Cestto', city: 'Gravataí', state: 'RS', regionGroup: 'Cestto Atacadista', monSatOpen: '07:00', monSatClose: '23:00', monSatClosesNextDay: false, sunOpen: '07:30', sunClose: '22:00', holidaySameAsSunday: false },
  { internalCode: 'CST-RS-003', name: 'Cestto Protásio', commercialFormat: 'Atacadista', brandGroup: 'Cestto', city: 'Porto Alegre', state: 'RS', regionGroup: 'Cestto Atacadista', monSatOpen: '07:00', monSatClose: '23:00', monSatClosesNextDay: false, sunOpen: '07:30', sunClose: '22:00', holidaySameAsSunday: false },
  { internalCode: 'CST-RS-004', name: 'Cestto Viamão', commercialFormat: 'Atacadista', brandGroup: 'Cestto', city: 'Viamão', state: 'RS', regionGroup: 'Cestto Atacadista', monSatOpen: '07:00', monSatClose: '23:00', monSatClosesNextDay: false, sunOpen: '07:30', sunClose: '22:00', holidaySameAsSunday: false },
];

const MON_SAT_DAYS: DayType[] = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

export function buildInitialUnits(): Unit[] {
  return RAW_ZAFFARI_STORES.map((s) => {
    const unitId = `unit-${s.internalCode.toLowerCase()}`;
    const operatingHours: UnitOperatingHour[] = [
      ...MON_SAT_DAYS.map((dayType) => ({
        unitId,
        dayType,
        isClosed: false,
        openTime: s.monSatOpen,
        closeTime: s.monSatClose,
        closesNextDay: s.monSatClosesNextDay,
      })),
      {
        unitId,
        dayType: 'sunday' as DayType,
        isClosed: false,
        openTime: s.sunOpen,
        closeTime: s.sunClose,
        closesNextDay: false,
      },
      {
        unitId,
        dayType: 'holiday' as DayType,
        isClosed: false,
        openTime: s.holidaySameAsSunday ? s.sunOpen : null,
        closeTime: s.holidaySameAsSunday ? s.sunClose : null,
        closesNextDay: false,
        notes: s.holidaySameAsSunday
          ? 'Publicado em conjunto com domingos'
          : 'Não informado separadamente na fonte pública',
      },
    ];

    return {
      id: unitId,
      organizationId: 'zaffari-local',
      internalCode: s.internalCode,
      name: s.name,
      commercialFormat: s.commercialFormat,
      brandGroup: s.brandGroup,
      address: `${s.city}, ${s.state}`,
      city: s.city,
      state: s.state,
      regionGroup: s.regionGroup,
      isDemo: false,
      sourceName: 'Localizador Oficial Grupo Zaffari',
      sourceUrl: ZAFFARI_SOURCE_URL,
      consultedAt: ZAFFARI_CONSULTED_AT,
      verificationStatus: 'public_initial_pending_operational_confirmation',
      userModified: false,
      active: true,
      updatedAt: ZAFFARI_CONSULTED_AT,
      operatingHours,
      specialDates: [],
    };
  });
}
