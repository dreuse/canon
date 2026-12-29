"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
    CREATE OR REPLACE FUNCTION documents_search_trigger() RETURNS trigger AS $$
    declare
      titles tsvector;
      "textLength" integer := 1000000;
    begin
      titles :=
        setweight(search_vector(coalesce(new.title, '')), 'A') ||
        setweight(search_vector(coalesce(array_to_string(new."previousTitles", ' , '), '')), 'C');
      begin
        new."searchVector" := titles ||
          setweight(search_vector(substring(coalesce(new.text, ''), 1, "textLength")), 'D');
        return new;
      exception when program_limit_exceeded then
        null;
      end;
      loop
        begin
          new."searchVector" := titles ||
            setweight(to_tsvector('english', substring(coalesce(new.text, ''), 1, "textLength")), 'D');
          return new;
        exception when program_limit_exceeded then
          if "textLength" = 0 then
            raise;
          end if;
          "textLength" := "textLength" / 2;
        end;
      end loop;
    end
    $$ LANGUAGE plpgsql;
    `);
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query(`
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
  },
};
