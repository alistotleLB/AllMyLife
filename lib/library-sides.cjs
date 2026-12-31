/*
 * Photos and documents are kept apart in the library (docs/plans/documents.md, sections 1 and 3). The one place that
 * says which side something is on and what may go together; the page's isDoc says the same.
 * On the documents side: every document, and a picture that was moved there (shelf 'doc'). An album whose kind is 'doc'
 * is a folder of documents.
 */
'use strict';
const isDoc = (it) => !!it && (it.kind === 'document' || it.shelf === 'doc');
// The same for a query on items. (DOC_SQL is NULL, not false, for a photo: never "NOT" it, use PHOTO_SQL.)
const DOC_SQL = "(kind = 'document' OR shelf = 'doc')";
const PHOTO_SQL = "(kind != 'document' AND shelf IS NULL)";
const isFolder = (album) => !!album && album.kind === 'doc';
// May this item be in this album, and this album in that one?
const fits = (it, album) => isDoc(it) === isFolder(album);
const nests = (album, parent) => isFolder(album) === isFolder(parent);
// A picture of a post stays with it: moved, the post would lose it.
const POSTS = new Set(['facebook', 'instagram', 'x', 'tumblr']);

module.exports = { isDoc, DOC_SQL, PHOTO_SQL, isFolder, fits, nests, POSTS };
