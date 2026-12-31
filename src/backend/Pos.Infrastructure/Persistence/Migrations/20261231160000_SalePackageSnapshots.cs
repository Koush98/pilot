using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Pos.Infrastructure.Persistence.Migrations
{
    public partial class SalePackageSnapshots : Migration
    {
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<decimal>(name: "PackageQuantity", table: "sale_lines", type: "numeric(18,3)", precision: 18, scale: 3, nullable: true);
            migrationBuilder.AddColumn<decimal>(name: "PackageFactor", table: "sale_lines", type: "numeric(18,3)", precision: 18, scale: 3, nullable: true);
        }

        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(name: "PackageQuantity", table: "sale_lines");
            migrationBuilder.DropColumn(name: "PackageFactor", table: "sale_lines");
        }
    }
}
