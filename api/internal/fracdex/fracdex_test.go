package fracdex_test

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/NarayanaSabari/velvet-otter-lab/api/internal/fracdex"
)

func TestBetweenProducesOrderedKeys(t *testing.T) {
	cases := []struct{ a, b string }{
		{"", ""},
		{"V", ""},
		{"", "V"},
		{"V", "W"},
		{"V0", "V1"},
	}
	for _, c := range cases {
		got, err := fracdex.Between(c.a, c.b)
		require.NoError(t, err, "Between(%q, %q)", c.a, c.b)
		if c.a != "" {
			require.Greater(t, got, c.a, "Between(%q, %q) = %q", c.a, c.b, got)
		}
		if c.b != "" {
			require.Less(t, got, c.b, "Between(%q, %q) = %q", c.a, c.b, got)
		}
	}
}

func TestRepeatedInsertionBetweenTheSamePairStaysOrdered(t *testing.T) {
	lo, hi := "V", "W"
	prev := lo
	for i := 0; i < 50; i++ {
		mid, err := fracdex.Between(prev, hi)
		require.NoError(t, err)
		require.Greater(t, mid, prev)
		require.Less(t, mid, hi)
		prev = mid
	}
}

// Appending used to fail after 384 items in one list. Start from a key at the
// old 64-digit limit, as production rows already are, and keep going.
func TestAppendingNeverRunsOutOfKeys(t *testing.T) {
	prev := strings.Repeat("z", 63) + "k"
	for i := 0; i < 5000; i++ {
		next, err := fracdex.Between(prev, "")
		require.NoError(t, err)
		require.Greater(t, next, prev)
		prev = next
	}
	require.Less(t, len(prev), 160)
}

func TestBetweenRejectsReversedArguments(t *testing.T) {
	_, err := fracdex.Between("W", "V")
	require.ErrorIs(t, err, fracdex.ErrOutOfOrder)
}
