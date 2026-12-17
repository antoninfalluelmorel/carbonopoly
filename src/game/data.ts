// Paramètres et cartes du Script de jeu v2 (onglet « Cartes et paramètres »).
// Toutes les valeurs d'argent sont en k€, le carbone en tonnes de CO2e.
// Modifier ce fichier suffit pour rééquilibrer le jeu, sans toucher au moteur.

export const PARAMS = {
  rounds: 6,
  firstYear: 2027,
  startCash: 65,
  factoryCapacity: 4,
  co2PriceStart: 260, // €/t
  extraCardCost: 1,
  redrawContractCost: 1, // repiocher un contrat
  marketPrice: 7,
  missingPenalty: 7,
  capPenaltyPerBrick: 2.5,
}

export type FactoryType = 'gaz' | 'elec'

export const FACTORIES: Record<FactoryType, { name: string; price: number; run: number; co2: number }> = {
  gaz: { name: 'Usine à gaz', price: 35, run: 4, co2: 10 },
  // L'électrique coûte plus cher à l'achat mais moins cher à faire tourner (retour de la partie test).
  elec: { name: 'Usine électrique', price: 60, run: 2.5, co2: 2 },
}

export interface SupplierDef {
  id: string
  name: string
  origin: string
  qty: number
  minTeams?: number // fournisseur présent seulement à partir de ce nombre d'équipes
  t: number // émissions comptées par argile
  realT?: number
  min: number // prix minimum par argile
  data: boolean // publie sa donnée environnementale
}

export const SUPPLIERS: SupplierDef[] = [
  { id: 'terra', name: 'Terra Import', origin: 'Import lointain', qty: 9, t: 4, realT: 3, min: 2, data: false },
  { id: 'centre', name: 'Argiles du Centre', origin: 'Industriel national', qty: 8, minTeams: 3, t: 2.5, min: 2.75, data: true },
  { id: 'carriere', name: 'Carrière locale', origin: 'Exploitant régional', qty: 6, t: 1.5, min: 3.75, data: true },
  { id: 'reterre', name: 'ReTerre', origin: 'Terre de réemploi', qty: 5, t: 0.5, min: 4, data: true },
]

export const BONUS_SUPPLIER: SupplierDef = {
  id: 'verte', name: 'Argile Verte', origin: 'Nouveau fournisseur', qty: 3, t: 1, min: 3, data: true,
}

export type ClientKind = 'standard' | 'bas' | 'engage' | 'grand' | 'grandbas'

export const CLIENTS: Record<ClientKind, { name: string; price: number; cap: number | null; missing: number }> = {
  standard: { name: 'Client standard', price: 9, cap: null, missing: 7 },
  bas: { name: 'Client bas carbone', price: 10.5, cap: 4, missing: 7 },
  engage: { name: 'Client engagé', price: 14, cap: 2.5, missing: 7 },
  grand: { name: 'Grand compte', price: 8, cap: null, missing: 14 },
  grandbas: { name: 'Grand compte bas carbone', price: 9.5, cap: 4, missing: 14 },
}

// Six paquets, un par année. `star` = retiré à 3 équipes.
export const CONTRACT_DECKS: { kind: ClientKind; bricks: number; star?: boolean }[][] = [
  [{ kind: 'standard', bricks: 2 }, { kind: 'standard', bricks: 2 }, { kind: 'standard', bricks: 3 }, { kind: 'standard', bricks: 3, star: true }],
  [{ kind: 'standard', bricks: 3 }, { kind: 'standard', bricks: 3, star: true }, { kind: 'standard', bricks: 4 }, { kind: 'bas', bricks: 3 }],
  [{ kind: 'standard', bricks: 4, star: true }, { kind: 'standard', bricks: 5 }, { kind: 'bas', bricks: 4 }, { kind: 'bas', bricks: 4 }],
  [{ kind: 'standard', bricks: 5, star: true }, { kind: 'bas', bricks: 5 }, { kind: 'bas', bricks: 5 }, { kind: 'engage', bricks: 4 }],
  [{ kind: 'grand', bricks: 8 }, { kind: 'bas', bricks: 6 }, { kind: 'bas', bricks: 6, star: true }, { kind: 'engage', bricks: 5 }],
  [{ kind: 'grandbas', bricks: 8 }, { kind: 'bas', bricks: 6, star: true }, { kind: 'engage', bricks: 6 }, { kind: 'engage', bricks: 6 }],
]

export type CardKind = 'outil' | 'coup'

export interface CardDef {
  id: string
  name: string
  count: number
  kind: CardKind
  axis: string
  effect: string
  reality: string
  needsTarget?: boolean
  needsQty?: number // quantité au choix (0..n)
}

export const PIOCHE: CardDef[] = [
  { id: 'blueon', name: 'BlueOn', count: 3, kind: 'outil', axis: 'Achats', effect: "Achetez tout de suite jusqu'à 2 argiles à 1 t pour 3,5 k€ pièce, hors enchères.", reality: "Plateforme d'achat qui affiche l'ACV des produits", needsQty: 2 },
  { id: 'ecosource', name: 'EcoSource', count: 2, kind: 'outil', axis: 'Achats', effect: 'Ce tour, le prix minimum des fournisseurs qui publient leur donnée baisse de 0,5 k€ pour vous, et vous êtes servi en premier à prix égal.', reality: 'Outil de sourcing responsable (effet à adapter au vrai outil)' },
  { id: 'acv', name: 'Analyse de cycle de vie', count: 3, kind: 'outil', axis: 'Écoconception', effect: 'Ce tour, une de vos usines produit 4 briques avec 3 argiles.', reality: "L'ACV repère où réduire la matière" },
  { id: 'rd', name: 'Équipe R&D', count: 1, kind: 'outil', axis: 'Écoconception', effect: "Payez 10 k€ : jusqu'à la fin, chaque usine produit 4 briques avec 3 argiles.", reality: "Un bureau d'études qui conçoit avec moins de matière" },
  { id: 'reemploi', name: 'Réemploi', count: 3, kind: 'outil', axis: 'Économie circulaire', effect: 'Récupérez 2 argiles de réemploi (0,5 t chacune) issues de vos briques livrées.', reality: 'Filières de réemploi des matériaux' },
  { id: 'cadre', name: 'Contrat-cadre', count: 2, kind: 'outil', axis: 'Vente', effect: 'Prenez en plus un contrat standard de 3 briques à 8 k€ la brique, à livrer ce tour.', reality: 'Accords-cadres avec les clients' },
  { id: 'aide', name: 'Aide à la décarbonation', count: 2, kind: 'outil', axis: 'Production', effect: 'Votre prochaine usine électrique coûte 15 k€ de moins.', reality: "Aides publiques à la décarbonation de l'industrie" },
  { id: 'veille', name: 'Veille réglementaire', count: 2, kind: 'outil', axis: 'Réglementation', effect: 'Regardez en secret la prochaine carte Réglementation.', reality: 'Anticiper coûte moins cher que subir' },
  { id: 'fidele', name: 'Client fidèle', count: 2, kind: 'outil', axis: 'Vente', effect: 'Ce tour, +1 k€ par brique livrée sur un contrat à plafond carbone.', reality: 'Clients qui valorisent la performance carbone' },
  { id: 'denonciation', name: 'Dénonciation de greenwashing', count: 2, kind: 'coup', axis: 'Coup bas', effect: 'La cible paie 3 k€ et ne touche pas le bonus « Client fidèle » ce tour.', reality: "Directive européenne contre l'écoblanchiment (2024)", needsTarget: true },
  { id: 'enjolivee', name: 'Donnée enjolivée', count: 2, kind: 'coup', axis: 'Coup bas', effect: 'La cible ajoute 5 t sur la piste carbone.', reality: 'Une donnée fournisseur se vérifie', needsTarget: true },
  { id: 'panne', name: "Panne d'usine", count: 2, kind: 'coup', axis: 'Coup bas', effect: 'Une usine de la cible ne produit que 2 briques ce tour.', reality: 'Un outil vieillissant coûte en disponibilité', needsTarget: true },
  { id: 'rupture', name: 'Rupture logistique', count: 2, kind: 'coup', axis: 'Coup bas', effect: 'La cible perd 2 argiles de son stock.', reality: 'Diversifier ses approvisionnements', needsTarget: true },
]

export interface RegDef { id: string; name: string; effect: string; reality: string }

export const REGULATIONS: RegDef[] = [
  { id: 'reporting', name: 'Reporting de durabilité', effect: "Chaque tour, une équipe qui a acheté de l'argile sans donnée publiée paie 2 k€ de vérification.", reality: 'Directive CSRD' },
  { id: 'prixco2', name: 'Hausse du prix du carbone', effect: 'Le prix du CO2 augmente de 40 €/t.', reality: 'Marché carbone européen (EU ETS)' },
  { id: 'macf', name: 'Ajustement carbone aux frontières', effect: "Chaque argile de Terra Import coûte 1 k€ de plus.", reality: 'MACF (CBAM), phase définitive depuis 2026' },
  { id: 'criteres', name: 'Critères environnementaux dans les marchés', effect: 'Dans les paquets des années suivantes, chaque client standard devient un client bas carbone (plafond de 4 t par brique).', reality: 'Loi Climat et résilience : critère environnemental obligatoire dans les marchés publics' },
  { id: 'seuil', name: 'Seuil carbone', effect: 'Une équipe qui émet plus de 30 t sur un tour paie 5 k€.', reality: 'Seuils RE2020 qui se durcissent par paliers' },
  { id: 'quotas', name: 'Fin des quotas gratuits', effect: "Le fonctionnement d'une usine à gaz coûte 2 k€ de plus par tour.", reality: "Sortie progressive des quotas gratuits de l'industrie européenne" },
  { id: 'donnees', name: 'Obligation de données produit', effect: 'Une argile sans donnée publiée compte désormais 6 t.', reality: 'Données par défaut majorées en RE2020' },
]

export interface EventDef { id: string; name: string; nature: string; effect: string }

export const LAUNCH_EVENT: EventDef = { id: 'lancement', name: "Lancement de l'activité", nature: 'Neutre', effect: 'Aucun effet. Première année à la tête de la briqueterie.' }

export const EVENTS: EventDef[] = [
  { id: 'calme', name: 'Marché calme', nature: 'Neutre', effect: 'Aucun effet.' },
  { id: 'gaz', name: 'Flambée du gaz', nature: 'Malus, géopolitique', effect: 'Le fonctionnement des usines à gaz double ce tour.' },
  { id: 'tension', name: 'Tension géopolitique', nature: 'Malus, géopolitique', effect: 'Terra Import ne livre pas ce tour.' },
  { id: 'penurie', name: "Pénurie d'argile", nature: 'Malus', effect: 'Chaque fournisseur offre 1 argile de moins.' },
  { id: 'canicule', name: 'Canicule', nature: 'Malus, climatique', effect: 'Chaque usine produit 3 briques au plus ce tour.' },
  { id: 'secheresse', name: 'Sécheresse', nature: 'Malus, climatique', effect: "La carrière locale n'offre que 2 argiles." },
  { id: 'nouveau', name: 'Nouveau fournisseur', nature: 'Bonus', effect: "Argile Verte s'installe : 3 argiles à 1 t, prix minimum 3 k€." },
  { id: 'salon', name: 'Salon professionnel', nature: 'Bonus', effect: 'Chaque équipe pioche une carte gratuite de plus.' },
  { id: 'subvention', name: "Subvention à l'électrification", nature: 'Bonus', effect: 'Une usine électrique achetée ce tour coûte 10 k€ de moins.' },
  { id: 'demande', name: 'Demande en hausse', nature: 'Bonus', effect: 'Le marché achète les briques en trop 9 k€ au lieu de 7 k€.' },
]

export type PhaseId =
  | 'reglementation' | 'evenement' | 'contrats' | 'usines' | 'pioche'
  | 'encheres' | 'production' | 'livraison' | 'bilan'

export interface PhaseDef {
  id: PhaseId
  n: number
  name: string
  temps: string
  minutes: number
  say: string // ce que dit l'animateur
  host: string // ce que fait l'animateur
  team: string // ce que décident les équipes
  decision: boolean // les équipes ont une décision à prendre dans l'outil
}

export const PHASES: PhaseDef[] = [
  { id: 'reglementation', n: 1, name: 'Réglementation', temps: 'Début de tour', minutes: 2, decision: false,
    say: '« Nouvelle réglementation : … Elle s’applique dès cette année et jusqu’à la fin de la partie. »',
    host: "L'outil tire une carte Réglementation (à partir du tour 2). Lisez son effet puis son encart. Elle reste en vigueur jusqu'à la fin.",
    team: 'Écoutez la nouvelle réglementation : elle s’applique jusqu’à la fin de la partie.' },
  { id: 'evenement', n: 2, name: 'Événement', temps: 'Début de tour', minutes: 1, decision: false,
    say: '« Événement de l’année : … »',
    host: "L'outil tire une carte Événement (au tour 1, « Lancement de l'activité »). Elle ne vaut que pour ce tour.",
    team: 'Un événement climatique ou géopolitique touche tout le monde, pour ce tour seulement.' },
  { id: 'contrats', n: 3, name: 'Contrats', temps: "Appel d'offres", minutes: 2, decision: true,
    say: '« Vous connaissez maintenant votre client. Choisissez vos usines en conséquence : vous n’avez pas encore acheté votre argile. Une livraison incomplète ou un plafond carbone dépassé vous coûteront cher. »',
    host: "L'outil tire un contrat par équipe dans le paquet de l'année. Chaque équipe l'accepte, le refuse ou en repioche un autre pour 1 k€.",
    team: 'Lisez votre contrat. Acceptez-le, refusez-le, ou repiochez-en un autre pour 1 k€ (une fois par an). Ce choix est définitif.' },
  { id: 'usines', n: 4, name: 'Usines', temps: "Appel d'offres", minutes: 3, decision: true,
    say: '« Chaque usine que vous gardez vous coûte et émet, qu’elle tourne ou non. Une usine à gaz pèse dans votre ratio carbone même si elle ne produit rien. »',
    host: "Les équipes achètent ou revendent leurs usines. À la fin de la phase, l'outil fait payer le fonctionnement et compte le CO2 de toutes les usines.",
    team: 'Achetez ou revendez des usines. À la fin de la phase, chaque usine paie son fonctionnement et émet son CO2, même si elle ne produit rien.' },
  { id: 'pioche', n: 5, name: 'Pioche', temps: "Appel d'offres", minutes: 2, decision: true,
    say: '« Chaque équipe a pioché une carte. Vous pouvez en piocher une de plus pour 1 k€. »',
    host: "L'outil donne une carte gratuite à chaque équipe. Les équipes peuvent en piocher une de plus et jouer leurs cartes.",
    team: 'Une carte gratuite, une de plus pour 1 k€. Jouez vos outils ; un coup bas se joue sur une autre équipe.' },
  { id: 'encheres', n: 6, name: 'Achats aux enchères', temps: 'Achats', minutes: 5, decision: true,
    say: '« L’entreprise qui achète est responsable des émissions de ce qu’elle achète. Un fournisseur qui ne publie pas sa donnée environnementale est compté au prix fort. »',
    host: "Les fournisseurs du tour sont révélés. Les équipes saisissent leurs offres secrètes. À la fin de la phase, l'outil sert les offres du prix le plus haut au plus bas.",
    team: 'Pour chaque fournisseur, proposez un prix par argile et une quantité. Les offres sont secrètes ; les plus offrants sont servis en premier.' },
  { id: 'production', n: 7, name: 'Production', temps: 'Production', minutes: 2, decision: true,
    say: '« Une usine qui tourne en dessous de sa capacité émet autant pour moins de briques : votre ratio monte. »',
    host: "Les équipes choisissent combien d'argiles transformer. À la fin de la phase, l'outil calcule les briques et le ratio carbone du tour.",
    team: "Choisissez combien d'argiles transformer. Chaque usine transforme jusqu'à 4 argiles en briques." },
  { id: 'livraison', n: 8, name: 'Livraison', temps: 'Livraison', minutes: 2, decision: true,
    say: '« Vous avez peut-être produit des briques très propres. Mais c’est l’entreprise entière qui doit tenir le plafond, pas seulement ces briques-là. »',
    host: "Les équipes indiquent combien de briques en trop elles gardent. À la fin de la phase, l'outil règle les contrats puis vend le reste au marché.",
    team: 'Votre contrat est réglé automatiquement. Choisissez combien de briques en trop vendre au marché ; les autres restent en stock.' },
  { id: 'bilan', n: 9, name: 'Bilan', temps: 'Livraison', minutes: 3, decision: false,
    say: '« Fin de l’année… » puis une question courte sur l’année écoulée.',
    host: "L'outil met à jour la piste carbone et les comptes. Posez la question du tour.",
    team: "Regardez votre tableau de bord de l'année et répondez à la question de l'animateur." },
]

export const BILAN_QUESTIONS = [
  'Comment avez-vous choisi vos fournisseurs ?',
  "Qu'est-ce que la nouvelle réglementation change pour vous ?",
  'Votre client vous a-t-il demandé du bas carbone ? Pouviez-vous répondre ?',
  "Gaz ou électrique, qu'est-ce qui guide votre choix ?",
  'Quelle équipe vous surprend, et pourquoi ?',
  'Qu’allez-vous transmettre à la quatrième génération ?',
]

export const DECOR = "Vous êtes la troisième génération à la tête de votre briqueterie familiale. Votre grand-père l'a fondée en 1962, au bord d'une carrière d'argile, avec un seul four. Votre mère l'a agrandie dans les années 1990 : un four à gaz moderne, des camions, des clients dans toute la région. Aujourd'hui, c'est votre tour. Le four à gaz tourne encore, la trésorerie est saine et vos clients de toujours vous font confiance. Mais le monde a changé : les maîtres d'ouvrage demandent l'empreinte carbone de vos briques, l'Europe met un prix sur le CO2, et les jeunes que vous recrutez vous demandent ce que vous faites pour le climat. Trois autres briqueteries de la région se disputent les mêmes chantiers. Vous avez six ans, un tour par année, avant de passer la main à la quatrième génération. Ce que vous lui transmettrez, c'est votre score : l'argent, les usines, et l'empreinte carbone qu'elle devra assumer."
