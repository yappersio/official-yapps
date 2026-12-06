// MIT License. Copyright (c) 2026 Yappers contributors.
//
// The bundled word lists: simple things that can be drawn, per language. The
// drawer picks one on their own device; the host checks the revealed word is in
// the list of the game's language.

export const WORDS = {
  en: [
    "apple", "banana", "bicycle", "bridge", "butterfly", "cactus", "camera", "candle", "castle", "cat",
    "chair", "clock", "cloud", "crown", "dinosaur", "dolphin", "door", "dragon", "duck", "elephant",
    "envelope", "feather", "fish", "flower", "fork", "ghost", "giraffe", "glasses", "guitar", "hammer",
    "hat", "helicopter", "house", "ice cream", "key", "kite", "ladder", "lamp", "lighthouse", "moon",
    "mountain", "mushroom", "octopus", "owl", "pencil", "penguin", "pizza", "rainbow", "robot", "rocket",
    "sailboat", "scissors", "snowman", "spider", "sun", "sword", "telephone", "tent", "tiger", "umbrella",
    "volcano", "whale",
  ],
  tr: [
    "elma", "muz", "bisiklet", "köprü", "kelebek", "kaktüs", "kamera", "mum", "kale", "kedi",
    "sandalye", "saat", "bulut", "taç", "dinozor", "yunus", "kapı", "ejderha", "ördek", "fil",
    "zarf", "tüy", "balık", "çiçek", "çatal", "hayalet", "zürafa", "gözlük", "gitar", "çekiç",
    "şapka", "helikopter", "ev", "dondurma", "anahtar", "uçurtma", "merdiven", "lamba", "deniz feneri", "ay",
    "dağ", "mantar", "ahtapot", "baykuş", "kalem", "penguen", "pizza", "gökkuşağı", "robot", "roket",
    "yelkenli", "makas", "kardan adam", "örümcek", "güneş", "kılıç", "telefon", "çadır", "kaplan", "şemsiye",
    "yanardağ", "balina",
  ],
  de: [
    "apfel", "banane", "fahrrad", "brücke", "schmetterling", "kaktus", "kamera", "kerze", "burg", "katze",
    "stuhl", "uhr", "wolke", "krone", "dinosaurier", "delfin", "tür", "drache", "ente", "elefant",
    "briefumschlag", "feder", "fisch", "blume", "gabel", "gespenst", "giraffe", "brille", "gitarre", "hammer",
    "hut", "hubschrauber", "haus", "eis", "schlüssel", "drachen", "leiter", "lampe", "leuchtturm", "mond",
    "berg", "pilz", "krake", "eule", "bleistift", "pinguin", "pizza", "regenbogen", "roboter", "rakete",
    "segelboot", "schere", "schneemann", "spinne", "sonne", "schwert", "telefon", "zelt", "tiger", "regenschirm",
    "vulkan", "wal",
  ],
  es: [
    "manzana", "plátano", "bicicleta", "puente", "mariposa", "cactus", "cámara", "vela", "castillo", "gato",
    "silla", "reloj", "nube", "corona", "dinosaurio", "delfín", "puerta", "dragón", "pato", "elefante",
    "sobre", "pluma", "pez", "flor", "tenedor", "fantasma", "jirafa", "gafas", "guitarra", "martillo",
    "sombrero", "helicóptero", "casa", "helado", "llave", "cometa", "escalera", "lámpara", "faro", "luna",
    "montaña", "seta", "pulpo", "búho", "lápiz", "pingüino", "pizza", "arcoíris", "robot", "cohete",
    "velero", "tijeras", "muñeco de nieve", "araña", "sol", "espada", "teléfono", "tienda de campaña", "tigre", "paraguas",
    "volcán", "ballena",
  ],
  fr: [
    "pomme", "banane", "vélo", "pont", "papillon", "cactus", "appareil photo", "bougie", "château", "chat",
    "chaise", "horloge", "nuage", "couronne", "dinosaure", "dauphin", "porte", "dragon", "canard", "éléphant",
    "enveloppe", "plume", "poisson", "fleur", "fourchette", "fantôme", "girafe", "lunettes", "guitare", "marteau",
    "chapeau", "hélicoptère", "maison", "glace", "clé", "cerf-volant", "échelle", "lampe", "phare", "lune",
    "montagne", "champignon", "pieuvre", "hibou", "crayon", "pingouin", "pizza", "arc-en-ciel", "robot", "fusée",
    "voilier", "ciseaux", "bonhomme de neige", "araignée", "soleil", "épée", "téléphone", "tente", "tigre", "parapluie",
    "volcan", "baleine",
  ],
  "pt-BR": [
    "maçã", "banana", "bicicleta", "ponte", "borboleta", "cacto", "câmera", "vela", "castelo", "gato",
    "cadeira", "relógio", "nuvem", "coroa", "dinossauro", "golfinho", "porta", "dragão", "pato", "elefante",
    "envelope", "pena", "peixe", "flor", "garfo", "fantasma", "girafa", "óculos", "violão", "martelo",
    "chapéu", "helicóptero", "casa", "sorvete", "chave", "pipa", "escada", "lâmpada", "farol", "lua",
    "montanha", "cogumelo", "polvo", "coruja", "lápis", "pinguim", "pizza", "arco-íris", "robô", "foguete",
    "veleiro", "tesoura", "boneco de neve", "aranha", "sol", "espada", "telefone", "barraca", "tigre", "guarda-chuva",
    "vulcão", "baleia",
  ],
};

export const LANGUAGES = Object.keys(WORDS);
