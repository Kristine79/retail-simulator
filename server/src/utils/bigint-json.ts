// Ensures BigInt values are serialized safely in JSON responses.
export function installBigIntJsonSerializer(): void {
  const proto = BigInt.prototype as unknown as { toJSON?: () => string };
  if (!proto.toJSON) {
    proto.toJSON = function () {
      return this.toString();
    };
  }
}
