using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Pos.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class PortalPaymentReferenceUnique : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateIndex(
                name: "IX_portal_payments_Reference",
                table: "portal_payments",
                column: "Reference",
                unique: true,
                filter: "\"Reference\" IS NOT NULL AND \"Status\" IN ('Pending', 'Paid')");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_portal_payments_Reference",
                table: "portal_payments");
        }
    }
}
