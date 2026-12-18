// Paramètres et cartes du Script de jeu v2 (onglet « Cartes et paramètres »).
// Toutes les valeurs d'argent sont en k€, le carbone en tonnes de CO2e.
// Modifier ce fichier suffit pour rééquilibrer le jeu, sans toucher au moteur.

export const PARAMS = {
  rounds: 6,
  minRounds: 3,
  maxRounds: 10,
  firstYear: 2027,
  startCash: 65,
  factoryCapacity: 4,
  co2PriceStart: 260, // €/t
  extraCardCost: 1,
  // Contrats : le 1er est gratuit, puis 1 k€, 2 k€, 3 k€… (retours du 17/12)
  contractDrawStep: 1,
  maxContractDraws: 5,
  marketPrice: 4, // revente directe : 4 k€ la brique (équilibrage du 17/12)
  marketPriceLow: 3, // événement « Baisse de la demande »
  missingPenalty: 7,
  capOverPrice: 5, // plafond carbone dépassé : les briques sont payées 5 k€ au lieu du prix du contrat
  loanStep: 10, // emprunts par tranche de 10 k€
  loanRate: 0.1, // 10 % d'intérêts par an, payés au début de la phase Finance
  supplyGrowth: 0.1, // +10 % d'argile proposée chaque année (hors événements)
  maxAdjustCash: 100, // correction animateur : au plus ±100 k€ (la saisie est en k€)
  maxAdjustCo2: 50,
  clayHike: 1, // carte « Flambée des cours de l'argile » : +1 k€ sur tous les prix minimums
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
  { id: 'terra', name: 'Terra Import', origin: 'Import lointain', qty: 7, t: 4, realT: 3, min: 2, data: false },
  { id: 'centre', name: 'Argiles du Centre', origin: 'Industriel national', qty: 7, minTeams: 3, t: 2.5, min: 2.5, data: true },
  { id: 'carriere', name: 'Carrière locale', origin: 'Exploitant régional', qty: 6, t: 1.5, min: 3.25, data: true },
  { id: 'reterre', name: 'ReTerre', origin: 'Terre de réemploi', qty: 5, t: 0.5, min: 3.5, data: true },
]

export const BONUS_SUPPLIER: SupplierDef = {
  id: 'verte', name: 'Argile Verte', origin: 'Nouveau fournisseur', qty: 3, t: 1, min: 2.75, data: true,
}

export type ClientKind = 'standard' | 'bas' | 'engage' | 'grand' | 'grandbas'

export const CLIENTS: Record<ClientKind, { name: string; price: number; cap: number | null; missing: number }> = {
  standard: { name: 'Client standard', price: 10, cap: null, missing: 7 },
  bas: { name: 'Client bas carbone', price: 12.5, cap: 4, missing: 7 },
  engage: { name: 'Client engagé', price: 16, cap: 2.5, missing: 7 },
  grand: { name: 'Grand compte', price: 9, cap: null, missing: 14 },
  grandbas: { name: 'Grand compte bas carbone', price: 11.5, cap: 4, missing: 14 },
}

// Six paquets, un par année. `star` = retiré à 3 équipes.
// Les contrats grossissent d'année en année : il faut investir dans des usines pour suivre (équilibrage du 17/12).
export const CONTRACT_DECKS: { kind: ClientKind; bricks: number; star?: boolean }[][] = [
  // Quelques petits contrats à plafond dès le début (au hasard dans le paquet) : investir tôt peut payer.
  [{ kind: 'standard', bricks: 2 }, { kind: 'standard', bricks: 3 }, { kind: 'standard', bricks: 3 }, { kind: 'bas', bricks: 2, star: true }],
  [{ kind: 'standard', bricks: 4 }, { kind: 'standard', bricks: 4, star: true }, { kind: 'bas', bricks: 3 }, { kind: 'bas', bricks: 4 }],
  [{ kind: 'standard', bricks: 5, star: true }, { kind: 'bas', bricks: 5 }, { kind: 'bas', bricks: 5 }, { kind: 'engage', bricks: 4 }],
  [{ kind: 'standard', bricks: 7, star: true }, { kind: 'bas', bricks: 6 }, { kind: 'bas', bricks: 7 }, { kind: 'engage', bricks: 5 }],
  [{ kind: 'grand', bricks: 10 }, { kind: 'bas', bricks: 8 }, { kind: 'bas', bricks: 8, star: true }, { kind: 'engage', bricks: 6 }],
  [{ kind: 'grandbas', bricks: 12 }, { kind: 'bas', bricks: 9, star: true }, { kind: 'engage', bricks: 8 }, { kind: 'engage', bricks: 8 }],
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
  until?: PhaseId // dernière phase de l'année où la carte a encore un effet
  icon: string
}

// Les cartes se gardent en main et se jouent à tout moment, tant qu'elles ont un effet (`until`).
// Chaque effet est écrit pour ne jamais être annulé par une réglementation ou un événement.
export const PIOCHE: CardDef[] = [
  { id: 'blueon', icon: '🛒', name: 'BlueOn', count: 3, kind: 'outil', axis: 'Achats', effect: "Achetez tout de suite jusqu'à 2 argiles à 1 t pour 3,5 k€ pièce, hors enchères.", reality: "Plateforme d'achat qui affiche l'ACV des produits", needsQty: 2 },
  { id: 'ecosource', icon: '🔎', name: 'EcoSource', count: 2, kind: 'outil', axis: 'Achats', until: 'encheres', effect: 'Aux enchères de cette année : prix minimum −0,5 k€ chez les fournisseurs qui publient leur donnée, et vous passez devant à prix égal.', reality: 'Outil de sourcing responsable' },
  { id: 'negociation', icon: '🤝', name: 'Négociation fournisseur', count: 2, kind: 'outil', axis: 'Achats', until: 'encheres', effect: 'Aux enchères de cette année, chaque argile obtenue vous coûte 0,5 k€ de moins (hors taxe frontière).', reality: 'Une négociation bien préparée' },
  { id: 'donnee', icon: '📊', name: 'Donnée fournisseur obtenue', count: 2, kind: 'outil', axis: 'Achats', until: 'encheres', effect: "Aux enchères de cette année, l'argile des fournisseurs sans donnée publiée compte pour vous sa vraie valeur (3 t), même avec « Obligation de données produit », et ne déclenche pas le « Reporting ».", reality: 'Demander la FDES ou l’EPD à son fournisseur' },
  { id: 'acv', icon: '♻️', name: 'Analyse de cycle de vie', count: 3, kind: 'outil', axis: 'Écoconception', until: 'production', effect: "Cette année, une de vos usines produit 1 brique de plus si elle transforme au moins 3 argiles.", reality: "L'ACV repère où réduire la matière" },
  { id: 'rd', icon: '🧪', name: 'Équipe R&D', count: 1, kind: 'outil', axis: 'Écoconception', effect: "Payez 10 k€ : jusqu'à la fin, chaque usine qui transforme au moins 3 argiles produit 1 brique de plus.", reality: "Un bureau d'études qui conçoit avec moins de matière" },
  { id: 'reemploi', icon: '🧱', name: 'Réemploi', count: 3, kind: 'outil', axis: 'Économie circulaire', effect: 'Récupérez 2 argiles de réemploi (0,5 t chacune).', reality: 'Filières de réemploi des matériaux' },
  { id: 'audit', icon: '⚡', name: 'Audit énergétique', count: 2, kind: 'outil', axis: 'Production', until: 'usines', effect: "Cette année, le fonctionnement de vos usines coûte 2 k€ de moins (après tous les autres effets).", reality: 'Audit énergétique obligatoire des grandes entreprises' },
  { id: 'cadre', icon: '📝', name: 'Contrat-cadre', count: 2, kind: 'outil', axis: 'Vente', until: 'livraison', effect: 'Ajoutez un contrat de 3 briques à 8 k€ la brique, sans plafond carbone, à livrer cette année.', reality: 'Accords-cadres avec les clients' },
  { id: 'fidele', icon: '💚', name: 'Client fidèle', count: 2, kind: 'outil', axis: 'Vente', until: 'livraison', effect: "Cette année, +1 k€ par brique livrée sur vos contrats à plafond carbone, si le plafond est tenu. Sans effet sur les contrats sans plafond.", reality: 'Clients qui valorisent la performance carbone' },
  { id: 'aide', icon: '🏛️', name: 'Aide à la décarbonation', count: 2, kind: 'outil', axis: 'Production', effect: "Votre prochaine usine électrique coûte 15 k€ de moins (cumulable avec une subvention).", reality: "Aides publiques à la décarbonation de l'industrie" },
  { id: 'veille', icon: '🔭', name: 'Veille réglementaire', count: 2, kind: 'outil', axis: 'Réglementation', effect: 'Regardez en secret la prochaine réglementation.', reality: 'Anticiper coûte moins cher que subir' },
  { id: 'flambee', icon: '📈', name: "Flambée des cours de l'argile", count: 2, kind: 'coup', axis: 'Coup bas', until: 'usines', effect: "Aux enchères de cette année, le prix minimum de tous les fournisseurs monte de 1 k€, pour toutes les équipes.", reality: "Les cours des matières premières peuvent s'envoler" },
  { id: 'denonciation', icon: '📢', name: 'Dénonciation de greenwashing', count: 2, kind: 'coup', axis: 'Coup bas', effect: 'La cible paie 3 k€. Si elle a joué « Client fidèle » cette année, elle perd ce bonus.', reality: "Directive européenne contre l'écoblanchiment (2024)", needsTarget: true },
  { id: 'enjolivee', icon: '🎭', name: 'Donnée enjolivée', count: 2, kind: 'coup', axis: 'Coup bas', effect: 'La cible ajoute 5 t à ses émissions.', reality: 'Une donnée fournisseur se vérifie', needsTarget: true },
  { id: 'panne', icon: '🔧', name: "Panne d'usine", count: 2, kind: 'coup', axis: 'Coup bas', until: 'production', effect: "Cette année, une usine de la cible ne transforme que 2 argiles.", reality: 'Un outil vieillissant coûte en disponibilité', needsTarget: true },
  { id: 'rupture', icon: '🚚', name: 'Rupture logistique', count: 2, kind: 'coup', axis: 'Coup bas', effect: "La cible perd 2 argiles de son stock, ou paie 2 k€ par argile qu'elle n'a pas.", reality: 'Diversifier ses approvisionnements', needsTarget: true },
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
  { id: 'canicule', name: 'Canicule', nature: 'Malus, climatique', effect: 'Chaque usine transforme 3 argiles au plus ce tour.' },
  { id: 'secheresse', name: 'Sécheresse', nature: 'Malus, climatique', effect: "La carrière locale n'offre que 2 argiles." },
  { id: 'nouveau', name: 'Nouveau fournisseur', nature: 'Bonus', effect: "Argile Verte s'installe : 3 argiles à 1 t, prix minimum 2,75 k€." },
  { id: 'salon', name: 'Salon professionnel', nature: 'Bonus', effect: 'Chaque équipe pioche une carte gratuite de plus.' },
  { id: 'subvention', name: "Subvention à l'électrification", nature: 'Bonus', effect: 'Une usine électrique achetée ce tour coûte 10 k€ de moins.' },
  { id: 'bce', name: 'La BCE relève ses taux', nature: 'Malus, économique', effect: 'Les intérêts des emprunts passent à 20 % cette année.' },
  { id: 'baisse', name: 'Baisse de la demande', nature: 'Malus, économique', effect: 'Le marché achète les briques 3 k€ au lieu de 4 k€.' },
  { id: 'demande', name: 'Demande en hausse', nature: 'Bonus', effect: 'Le marché achète les briques 7 k€ au lieu de 4 k€.' },
]

export type PhaseId =
  | 'reglementation' | 'evenement' | 'contrats' | 'usines' | 'pioche' | 'finance'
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
  { id: 'reglementation', n: 1, name: 'Réglementation', temps: 'Début de tour', minutes: 1, decision: false,
    say: '« Nouvelle réglementation : … Elle s’applique dès cette année et jusqu’à la fin de la partie. »',
    host: "L'outil tire une carte Réglementation (à partir du tour 2). Lisez son effet puis son encart. Elle reste en vigueur jusqu'à la fin.",
    team: 'Écoutez la nouvelle réglementation : elle s’applique jusqu’à la fin de la partie.' },
  { id: 'evenement', n: 2, name: 'Événement', temps: 'Début de tour', minutes: 1, decision: false,
    say: '« Événement de l’année : … »',
    host: "L'outil tire une carte Événement (au tour 1, « Lancement de l'activité »). Elle ne vaut que pour ce tour.",
    team: 'Un événement climatique ou géopolitique touche tout le monde, pour ce tour seulement.' },
  { id: 'contrats', n: 3, name: 'Contrats', temps: "Appel d'offres", minutes: 2, decision: true,
    say: '« Voilà vos clients de l’année. Vous n’avez pas encore votre argile : une livraison ratée ou un plafond carbone dépassé coûte cher. »',
    host: "Chaque équipe reçoit un contrat. Elle peut en piocher d'autres (1er gratuit, puis 1 k€, 2 k€…) et accepte ou refuse chacun.",
    team: 'Acceptez ou refusez chaque contrat. Besoin de plus ? Piochez-en un autre.' },
  { id: 'pioche', n: 4, name: 'Pioche', temps: "Appel d'offres", minutes: 1, decision: false,
    say: "« Une carte offerte pour chacun, une de plus pour 1 k€. Gardez-les en main : elles se jouent quand vous voulez. »",
    host: "L'outil donne une carte à chaque équipe. Une carte de plus coûte 1 k€, seulement pendant cette phase. Les cartes se jouent à tout moment de l'année.",
    team: 'Une carte offerte, une de plus pour 1 k€. Vos cartes se jouent à tout moment.' },
  { id: 'finance', n: 5, name: 'Finance', temps: 'Investissement', minutes: 1, decision: true,
    say: '« Besoin de cash ? La banque prête par tranches de 10 k€, à 10 % par an. Et on ne rembourse qu’ici. »',
    host: "Les intérêts des emprunts (10 %) sont payés en entrant dans la phase. Les équipes peuvent emprunter ou rembourser par tranches de 10 k€. Une équipe à découvert emprunte d'office.",
    team: 'Empruntez ou remboursez par tranches de 10 k€, puis validez.' },
  { id: 'usines', n: 6, name: 'Usines', temps: 'Investissement', minutes: 2, decision: true,
    say: '« Chaque usine que vous gardez vous coûte et émet, qu’elle tourne ou non. Une usine à gaz pèse dans votre ratio carbone même si elle ne produit rien. »',
    host: "Les équipes achètent ou revendent leurs usines. À la fin de la phase, l'outil fait payer le fonctionnement et compte le CO2 de toutes les usines.",
    team: 'Achetez ou revendez vos usines.' },
  { id: 'encheres', n: 7, name: 'Achats aux enchères', temps: 'Achats', minutes: 2.5, decision: true,
    say: '« L’entreprise qui achète est responsable des émissions de ce qu’elle achète. Un fournisseur qui ne publie pas sa donnée environnementale est compté au prix fort. »',
    host: "Les fournisseurs du tour sont révélés. Les équipes saisissent leurs offres secrètes. À la fin de la phase, l'outil sert les offres du prix le plus haut au plus bas.",
    team: 'Offres secrètes. Le plus offrant est servi en premier ; à prix égal, le premier à valider.' },
  { id: 'production', n: 8, name: 'Production', temps: 'Production', minutes: 1.5, decision: true,
    say: '« Une usine qui tourne en dessous de sa capacité émet autant pour moins de briques : votre ratio monte. »',
    host: "Les équipes choisissent combien d'argiles transformer. À la fin de la phase, l'outil calcule les briques et le ratio carbone.",
    team: "Choisissez combien d'argiles transformer." },
  { id: 'livraison', n: 9, name: 'Livraison', temps: 'Livraison', minutes: 1.5, decision: true,
    say: '« Vous avez peut-être produit des briques très propres. Mais c’est l’entreprise entière qui doit tenir le plafond, pas seulement ces briques-là. »',
    host: "Chaque équipe livre ses contrats un par un et choisit combien de briques vendre au marché. À la fin de la phase, les contrats non livrés le sont d'office.",
    team: 'Livrez vos contrats, puis vendez ou stockez votre surplus.' },
  { id: 'bilan', n: 10, name: 'Bilan', temps: 'Livraison', minutes: 1.5, decision: false,
    say: '« Fin de l’année… » puis une question courte sur l’année écoulée.',
    host: "L'outil met à jour la piste carbone et les comptes. Posez la question du tour.",
    team: 'Fin de l’année. Jetez un œil à votre tableau de bord.' },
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
