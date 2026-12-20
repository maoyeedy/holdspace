// Local shapes for the server JSON the dev scripts consume; these declarations emit nothing.
interface BoothCard {
  id: string;
  name: string;
  question: string;
  color: string;
  hints: string[];
}

interface BoothConfigResponse {
  title: string;
  lang: string;
  event?: string;
  cards: BoothCard[];
}

interface BoothEntryResponse {
  ts: string;
  card: string | null;
  question: string;
  text: string;
  unsent?: boolean;
  game?: string | null;
}

interface BoothSetupResponse {
  cfg: BoothConfigResponse;
  event: string;
  folder: string;
}
