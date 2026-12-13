import generatedAuthorPhotos from "./verifiedAuthorPhotos.generated.json";

// Curated portraits take precedence over batch-collected records. Both maps
// contain only identity-checked, locally stored photographs.
const verifiedAuthorPhotos = {
  ...generatedAuthorPhotos,
  "Dickens, Charles": "/images/authors/charles-dickens.png",
  "Twain, Mark": "/images/authors/mark-twain.jpg",
  "Nietzsche, Friedrich Wilhelm": "/images/authors/friedrich-nietzsche.jpg",
  "Wilde, Oscar": "/images/authors/oscar-wilde.jpg",
  "Doyle, Arthur Conan": "/images/authors/arthur-conan-doyle.jpg",
  "Wells, H. G. (Herbert George)": "/images/authors/h-g-wells.jpg",
  "James, William": "/images/authors/william-james.jpg",
  "Verne, Jules": "/images/authors/jules-verne.jpg",
  "Darwin, Charles": "/images/authors/charles-darwin.jpg",
  "Tolstoy, Leo, graf": "/images/authors/leo-tolstoy.jpg",
  "Chesterton, G. K. (Gilbert Keith)": "/images/authors/g-k-chesterton.jpg",
  "Chekhov, Anton Pavlovich": "/images/authors/anton-chekhov.jpg",
  "Mill, John Stuart": "/images/authors/john-stuart-mill.jpg",
  "Freud, Sigmund": "/images/authors/sigmund-freud.jpg",
};

export default verifiedAuthorPhotos;
