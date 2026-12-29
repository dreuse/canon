"use strict";

const shortenUntilItFits = require("./20261229160000-shorten-document-search-text-until-it-fits");

const REINDEX_BATCH_SIZE = 200;

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.sequelize.query(String.raw`
    CREATE OR REPLACE FUNCTION search_fold(content text) RETURNS text AS $$
      select regexp_replace(
        regexp_replace(
          regexp_replace(
            translate(lower(content), 'áàâãäéèêëíìîïóòôõöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn'),
            '(\w\w)[ao]es\M', '\1ao', 'g'
          ),
          '(\w\w[aeou])is\M', '\1l', 'g'
        ),
        '(\w\w)ens\M', '\1em', 'g'
      );
    $$ LANGUAGE sql IMMUTABLE PARALLEL SAFE;

    CREATE OR REPLACE FUNCTION search_vector(content text) RETURNS tsvector AS $$
      select to_tsvector('english', content) ||
        to_tsvector('portuguese', content) ||
        to_tsvector('english', search_fold(content));
    $$ LANGUAGE sql IMMUTABLE PARALLEL SAFE;

    CREATE OR REPLACE FUNCTION search_query(query text) RETURNS tsquery AS $$
    declare
      matches tsquery := to_tsquery('english', query);
      excluded text;
    begin
      if numnode(matches) = 0 then
        return matches;
      end if;

      matches := matches ||
        to_tsquery('portuguese', query) ||
        to_tsquery('english', search_fold(query));

      select string_agg(term[1], '&') into excluded
        from regexp_matches(query, '(!(?:\([^()]*\)|(?:\\.|[^&|()!\\])+))', 'g') term;
      if excluded is null then
        return matches;
      end if;

      return matches &&
        to_tsquery('english', excluded) &&
        to_tsquery('portuguese', excluded) &&
        to_tsquery('english', search_fold(excluded));
    end
    $$ LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE;

    CREATE OR REPLACE FUNCTION documents_search_trigger() RETURNS trigger AS $$
    declare
      titles tsvector;
    begin
      titles :=
        setweight(search_vector(coalesce(new.title, '')), 'A') ||
        setweight(search_vector(coalesce(array_to_string(new."previousTitles", ' , '), '')), 'C');
      begin
        new."searchVector" := titles ||
          setweight(search_vector(substring(coalesce(new.text, ''), 1, 1000000)), 'D');
      exception when program_limit_exceeded then
        begin
          new."searchVector" := titles ||
            setweight(to_tsvector('english', substring(coalesce(new.text, ''), 1, 1000000)), 'D');
        exception when program_limit_exceeded then
          new."searchVector" := titles ||
            setweight(to_tsvector('english', substring(coalesce(new.text, ''), 1, 500000)), 'D');
        end;
      end;
      return new;
    end
    $$ LANGUAGE plpgsql;
    `);
    await shortenUntilItFits.up(queryInterface);

    let documents = [];
    do {
      documents = await queryInterface.sequelize.query(
        `SELECT id FROM documents WHERE id > :lastId ORDER BY id LIMIT :limit`,
        {
          type: Sequelize.QueryTypes.SELECT,
          replacements: {
            lastId:
              documents.at(-1)?.id ?? "00000000-0000-0000-0000-000000000000",
            limit: REINDEX_BATCH_SIZE,
          },
        }
      );
      if (documents.length) {
        await queryInterface.sequelize.query(
          `UPDATE documents SET title = title WHERE id IN (:ids)`,
          { replacements: { ids: documents.map(({ id }) => id) } }
        );
      }
    } while (documents.length === REINDEX_BATCH_SIZE);
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query(`
    CREATE OR REPLACE FUNCTION documents_search_trigger() RETURNS trigger AS $$
    begin
      begin
        new."searchVector" :=
          setweight(to_tsvector('english', coalesce(new.title, '')),'A') ||
          setweight(to_tsvector('english', coalesce(array_to_string(new."previousTitles", ' , '),'')),'C') ||
          setweight(to_tsvector('english', substring(coalesce(new.text, ''), 1, 1000000)), 'D');
      exception when program_limit_exceeded then
        new."searchVector" :=
          setweight(to_tsvector('english', coalesce(new.title, '')),'A') ||
          setweight(to_tsvector('english', coalesce(array_to_string(new."previousTitles", ' , '),'')),'C') ||
          setweight(to_tsvector('english', substring(coalesce(new.text, ''), 1, 500000)), 'D');
      end;
      return new;
    end
    $$ LANGUAGE plpgsql;

    DROP FUNCTION IF EXISTS search_query(text);
    DROP FUNCTION IF EXISTS search_vector(text);
    DROP FUNCTION IF EXISTS search_fold(text);
    `);
  },
};
