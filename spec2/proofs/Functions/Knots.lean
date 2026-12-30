import Functions.Opening
namespace CallStudy
namespace FunStudy
open Visible Shape Short Authority.Group

-- One already-resolved recursive component. Allocate a single monotype
-- for each member and use that same term at every recursive reference.
-- Out-of-component names have already been instantiated in localFacts.
def target (cs : List Code) (i : Nat) :=
  ((cs[i]?).map Code.mono).getD (atom 0)

def equations (cs : List Code) : Equations :=
  cs.flatMap fun c => c.localFacts ++ c.refs.map (fun r => (r.actual,target cs r.dest))

def typed (cs : List Code) (s : Sub) :=
  ∀ c ∈ cs, solves s c.localFacts ∧
    ∀ r ∈ c.refs, act s r.actual = act s (target cs r.dest)

theorem allEqs (s : Sub) (es : Equations) :
    solves s es ↔ ∀ p ∈ es, act s p.1 = act s p.2 := by
  induction es with
  | nil => simp [solves]
  | cons e es ih => cases e; simp [solves,ih]

theorem compiled (s : Sub) (cs : List Code) :
    solves s (equations cs) ↔ typed cs s := by
  simp only [allEqs,typed,equations,List.mem_flatMap,List.mem_append,List.mem_map]
  constructor
  · intro h c m
    exact ⟨fun p j => h p ⟨c,m,.inl j⟩,fun r j => h _ ⟨c,m,.inr ⟨r,j,rfl⟩⟩⟩
  · rintro h p ⟨c,m,l|⟨r,j,rfl⟩⟩
    · exact (h c m).1 p l
    · exact (h c m).2 r j

theorem uniqueUse {s cs c d r u} (ok : typed cs s) (l : c ∈ cs) (k : d ∈ cs)
    (x : r ∈ c.refs) (y : u ∈ d.refs) (same : r.dest = u.dest) :
    act s r.actual = act s u.actual := by
  rw [(ok c l).2 r x,(ok d k).2 u y,same]

def sourceType (ms : List Member) (s : Sub) :=
  ∃ cs, collect ms = some cs ∧ typed cs s

theorem mixedTyping (mode : Nat → Bool) (cs : List Code) (s : Sub) :
    sourceType (spell mode 0 cs) s ↔ solves s (equations cs) := by
  simp [sourceType,recover,compiled]

-- This gives the principal substitution for ordinary equations.
-- Constraints and effects still go to their respective solvers.
theorem principal (mode : Nat → Bool) (cs : List Code) :
    (∀ s, ¬ sourceType (spell mode 0 cs) s) ∨
    ∃ s, sourceType (spell mode 0 cs) s ∧
      ∀ u, sourceType (spell mode 0 cs) u → ∀ i, act u (s i) = u i := by
  simp only [mixedTyping]
  cases solve (equations cs) with
  | impossible h => exact .inl h
  | ok s good best => exact .inr ⟨s,good,best⟩

-- All members (before partition into components). The existing block
-- requirement test still needs a complete witness in a single member.
def coverage (fixed : List Key) (ms : List Member) (ws : List Want) :=
  (collect ms).any fun cs => covered fixed (cs.map Code.signature) ws

theorem sameRequirements (mode : Nat → Bool) (cs : List Code)
    (fixed : List Key) (ws : List Want) :
    coverage fixed (spell mode 0 cs) ws = true ↔
      ∀ w ∈ ws, ∃ c ∈ cs, w ∈ (attach fixed c.signature ws).wants := by
  simp [coverage,recover,noLost]
  constructor
  · intro h w m
    obtain ⟨_,⟨c,hc,rfl⟩,hw⟩ := h w m
    exact ⟨c,hc,hw⟩
  · intro h w m
    obtain ⟨c,hc,hw⟩ := h w m
    exact ⟨_,⟨c,hc,rfl⟩,hw⟩

theorem sameInput (cs : List Code) (a b : Nat → Bool) (check : List Code → α) :
    (collect (spell a 0 cs)).map check = (collect (spell b 0 cs)).map check := by
  rw [recover, recover]

-- The RHS f = g() can be well typed despite failing initialization.
def int := atom 10
def unary := app (app (atom 21) int) int
def nullary (x : Shape) := app (atom 20) x
-- variable 0 is f and variable 1 is g, f has the written unary type.
def eagerFacts : Equations :=
  [(hole 0,unary), (hole 1,nullary (hole 0)), (hole 1,nullary unary)]
theorem typeAloneInsufficient (g : Code) :
    (∃ s, solves s eagerFacts) ∧
    initial (fun i => if i = 1 then some g else none) readF (.call 1) = none :=
  ⟨⟨fun i => if i = 0 then unary else nullary unary,rfl,rfl,rfl,trivial⟩,
    (reverseOrderFails g).2⟩
end FunStudy
end CallStudy
