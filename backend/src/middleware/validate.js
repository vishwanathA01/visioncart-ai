// Validates and replaces req.body / req.query / req.params with parsed values.
const validate = (schemas) => (req, _res, next) => {
  try {
    for (const key of ["body", "query", "params"]) {
      if (schemas[key]) {
        const parsed = schemas[key].parse(req[key] ?? {});
        if (key === "query") {
          Object.defineProperty(req, "query", { value: parsed, writable: true, configurable: true });
        } else {
          req[key] = parsed;
        }
      }
    }
    next();
  } catch (error) {
    next(error);
  }
};

module.exports = validate;
