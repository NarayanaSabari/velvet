package store_test

import (
	"testing"

	"github.com/NarayanaSabari/velvet-otter-lab/api/internal/store"
	"github.com/stretchr/testify/require"
)

func TestLoginReturnToOnlyAllowsAgentConsent(t *testing.T) {
	for _, path := range []string{"", "/cli/approve?code=ABCD-EFGH", "/mcp/approve?request=9fcb4117-ee17-4ad5-9aec-3a502591098b"} {
		require.True(t, store.ValidLoginReturnTo(path), path)
	}
	for _, path := range []string{"//evil.example", "/\\evil.example", "https://evil.example", "/cli/approve?code=ABCD-EFGH\n", "/cli/approve?code=ABCD-EFGH&x=y", "/cli/approve?code=ABCD-EFGH#x", "/cli/approve?code=0000-1111", "/mcp/approve?request=9fcb4117-ee17-4ad5-9aec-3a502591098b&next=https://evil.example", "/mcp/approve?request=not-a-uuid"} {
		require.False(t, store.ValidLoginReturnTo(path), path)
	}
}
