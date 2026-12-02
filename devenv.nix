{
  pkgs,
  lib,
  config,
  ...
}:
{
  # devenv.sh/languages/
  languages.javascript = {
    enable = true;
    package = pkgs.nodejs_22;
    npm.enable = true;
    pnpm.enable = true;
    pnpm.package = pkgs.pnpm;
  };
 
  # See full reference at https://devenv.sh/reference/options/
}
 