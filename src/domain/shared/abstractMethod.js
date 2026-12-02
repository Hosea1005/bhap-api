'use strict';

function abstractMethod(className, methodName) {
  throw new Error(
    `${className}.${methodName}() belum diimplementasikan oleh implementasinya.`
  );
}

module.exports = { abstractMethod };
