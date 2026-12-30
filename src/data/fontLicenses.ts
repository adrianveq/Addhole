export interface FontLicenseEntry {
  family: string
  copyright: string
  license?: string
  reservedName?: string
  url?: string
}

export interface LibraryLicenseEntry {
  name: string
  license: string
  note?: string
  url?: string
}

export const OPEN_SOURCE_LIBRARIES: LibraryLicenseEntry[] = [
  { name: "Three.js", license: "MIT License" },
  {
    name: "manifold-3d",
    license: "Apache License 2.0 (The Manifold Authors)",
    url: "https://github.com/elalish/manifold",
  },
  { name: "three-bvh-csg & three-mesh-bvh", license: "MIT License" },
  { name: "opentype.js", license: "MIT License" },
  { name: "fflate", license: "MIT License" },
  { name: "React", license: "MIT License" },
  {
    name: "occt-import-js",
    license: "MIT License",
    url: "https://github.com/kovacsv/occt-import-js",
  },
  {
    name: "Open CASCADE Technology (OCCT)",
    license: "GNU LGPL 2.1 with OCCT Exception",
    note: "Loaded dynamically via occt-import-js for STEP import",
    url: "https://www.opencascade.com/",
  },
]

export const FONT_LICENSE_ENTRIES: FontLicenseEntry[] = [
  {
    family: "Bead",
    copyright: "Copyright 2026 Printago, Inc.",
    reservedName: "Bead",
    url: "https://printago.io/bead",
  },
  {
    family: "Overpass",
    copyright: "Copyright 2011–2021 Red Hat, Inc. (Delve Withrington)",
    reservedName: "Overpass",
  },
  {
    family: "Varela Round",
    copyright: "Copyright 2011 The Varela Round Project Authors (Joe Prince)",
    reservedName: "Varela Round",
  },
  {
    family: "Roboto",
    copyright: "Copyright 2011 The Roboto Project Authors (Christian Robertson)",
    license: "Apache License 2.0",
  },
  {
    family: "Orbitron",
    copyright: "Copyright 2009 The Orbitron Project Authors (Matt McInerney)",
    reservedName: "Orbitron",
  },
  {
    family: "Bebas Neue",
    copyright: "Copyright 2010–2018 The Bebas Neue Project Authors (Ryoichi Tsunekawa)",
    reservedName: "Bebas Neue",
  },
  {
    family: "Anton",
    copyright: "Copyright 2011 The Anton Project Authors (Vernon Adams)",
    reservedName: "Anton",
  },
  {
    family: "Bungee",
    copyright: "Copyright 2016 The Bungee Project Authors (David Jonathan Ross)",
    reservedName: "Bungee",
  },
  {
    family: "Pacifico",
    copyright: "Copyright 2011 The Pacifico Project Authors (Vernon Adams, Jacques Le Bailly, Botjo Nikoltchev, Ani Petrova)",
    reservedName: "Pacifico",
  },
  {
    family: "Baloo 2",
    copyright: "Copyright 2019 The Baloo 2 Project Authors (Ek Type)",
    reservedName: "Baloo 2",
  },
  {
    family: "Nunito",
    copyright: "Copyright 2014 The Nunito Project Authors (Vernon Adams, Jacques Le Bailly)",
    reservedName: "Nunito",
  },
  {
    family: "Fredoka",
    copyright: "Copyright 2015 The Fredoka Project Authors (Milena Brandao, Hafontia)",
    reservedName: "Fredoka",
  },
  {
    family: "Rubik",
    copyright: "Copyright 2015 The Rubik Project Authors (Hubert & Fischer, Meir Sadan, Cyreal)",
    reservedName: "Rubik",
  },
  {
    family: "Lato",
    copyright: "Copyright 2010–2015 Łukasz Dziedzic (tyPoland)",
    reservedName: "Lato",
  },
  {
    family: "Signika",
    copyright: "Copyright 2011 The Signika Project Authors (Anna Giedryś)",
    reservedName: "Signika",
  },
  {
    family: "Inter",
    copyright: "Copyright 2016 The Inter Project Authors (Rasmus Andersson)",
    reservedName: "Inter",
  },
  {
    family: "Montserrat",
    copyright: "Copyright 2011 The Montserrat Project Authors (Julieta Ulanovsky)",
    reservedName: "Montserrat",
  },
  {
    family: "Oswald",
    copyright: "Copyright 2011 The Oswald Project Authors (Vernon Adams, Kalapi Gajjar, Cyreal)",
    reservedName: "Oswald",
  },
  {
    family: "Playfair Display",
    copyright: "Copyright 2011 The Playfair Display Project Authors (Claus Eggers Sørensen)",
    reservedName: "Playfair Display",
  },
  {
    family: "JetBrains Mono",
    copyright: "Copyright 2020 JetBrains s.r.o. (Philipp Nurullin)",
    reservedName: "JetBrains Mono",
  },
  {
    family: "Brygada 1918",
    copyright: "Copyright 2018 The Brygada 1918 Project Authors (Mateusz Machalski, Borys Kosmynka, Ania Wieluńska, Przemysław Hoffer)",
    reservedName: "Brygada 1918",
  },
  {
    family: "Bona Nova",
    copyright: "Copyright 2017 The Bona Nova Project Authors (Andrzej Heidrich, Mateusz Machalski)",
    reservedName: "Bona Nova",
  },
  {
    family: "Cyrulik",
    copyright: "Copyright 2016 Warszawskie Kroje (Maciej Połczyński)",
    reservedName: "Cyrulik",
  },
  {
    family: "Zakład",
    copyright: "Copyright 2016 Warszawskie Kroje (Szymon Sznajder)",
    reservedName: "Zakład",
  },
]

export const SIL_OFL_1_1_TEXT = `SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide development of collaborative font projects, to support the font creation efforts of academic and linguistic communities, and to provide a free and open framework in which fonts may be shared and improved in partnership with others.

The OFL allows the licensed fonts to be used, studied, modified and redistributed freely as long as they are not sold by themselves. The fonts, including any derivative works, can be bundled, embedded, redistributed and/or sold with any software provided that any reserved names are not used by derivative works. The fonts and derivatives, however, cannot be released under any other type of license. The requirement for fonts to remain under this license does not apply to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright Holder(s) under this license and clearly marked as such. This may include source files, build scripts and documentation.
"Reserved Font Name" refers to any names specified as such after the copyright statement(s).
"Original Version" refers to the collection of Font Software components as distributed by the Copyright Holder(s).
"Modified Version" refers to any derivative made by adding to, deleting, or substituting — in part or in whole — any of the components of the Original Version, by changing formats or by porting the Font Software to a new environment.
"Author" refers to any designer, engineer, programmer, technical writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining a copy of the Font Software, to use, study, copy, merge, embed, modify, redistribute, and sell modified and unmodified copies of the Font Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components, in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled, redistributed and/or sold with any software, provided that each copy contains the above copyright notice and this license. These can be included either as stand-alone text files, human-readable headers or in the appropriate machine-readable metadata fields within text or binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font Name(s) unless explicit written permission is granted by the corresponding Copyright Holder. This restriction only applies to the primary font name as presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font Software shall not be used to promote, endorse or advertise any Modified Version, except to acknowledge the contribution(s) of the Copyright Holder(s) and the Author(s) or with their explicit written permission.

5) The Font Software, modified or unmodified, in part or in whole, must be distributed entirely under this license, and must not be distributed under any other license. The requirement for fonts to remain under this license does not apply to any document created using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR THE OTHER DEALINGS IN THE FONT SOFTWARE.`
