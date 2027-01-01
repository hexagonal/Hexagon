import Instances.Groups
import Instances.Evidence
namespace ConstraintStudy
namespace Split
open Visibility Homes HomeEvidence

-- `rank` lists the cycles of the dependency graph from the bottom up:
-- a use never points to a later rank, and equal ranks mean the same cycle.
def Ranked (g : Graph) (rank : Nat → Nat) :=
  ∀ x y, (x,y) ∈ g → rank y ≤ rank x ∧ (rank y = rank x → Path g y x)

theorem down {g : Graph} {rank : Nat → Nat} (r : Ranked g rank) {x y : Nat}
    (p : Path g x y) : rank y ≤ rank x := by
  induction p with
  | here => exact Nat.le_refl _
  | step _ e ih => exact Nat.le_trans (r _ _ e).1 ih

-- One explicit group per cycle that holds a handwritten instance, written in
-- rank order. Automatic requests stay where they are, as early as you like.
-- The strict test accepts this for every graph that can be ranked.
theorem fits {g : Graph} {rank pos : Nat → Nat} {inGroup : Nat → Prop}
    (r : Ranked g rank)
    (whole : ∀ x y, inGroup x → Path g x y → Path g y x → inGroup y)
    (placed : ∀ x, inGroup x → pos x = rank x)
    (early : ∀ x, pos x ≤ rank x) : Groups.Valid g pos inGroup := by
  intro x y hx e
  rcases Nat.eq_or_lt_of_le (r x y e).1 with same | lower
  · have hy := whole x y hx (.step .here e) ((r x y e).2 same)
    exact .inl ⟨hy, by rw [placed y hy, placed x hx, same]⟩
  · refine .inr (Nat.lt_of_le_of_lt ?_ (placed x hx ▸ lower))
    exact (before ..).mpr fun z p => Nat.le_trans (early z) (down r p)

-- 0 = derived Show<Tray>, 1 = handwritten Show<Leaf>, 2 = Size<Leaf>.
-- There is no cycle. One group for 1 and 2 fails, and two instances pass.
def tray : Graph := [(0,1),(2,0)]
def hand (x : Nat) := x = 1 ∨ x = 2

theorem oneGroupFails (pos : Nat → Nat) (h : pos 1 = pos 2) :
    ¬ Groups.Valid tray pos hand := by
  intro ok
  rcases ok 2 0 (.inr rfl) (by decide) with ⟨h0,_⟩ | lt
  · exact absurd h0 (by unfold hand; decide)
  · have := (before tray pos 0 _).mp (Nat.le_refl _) 1 (.step .here (by decide))
    omega

theorem splitPasses : Groups.Valid tray id hand := by
  intro x y hx e
  simp only [tray, List.mem_cons, Prod.mk.injEq, List.not_mem_nil, or_false] at e
  rcases e with ⟨rfl,rfl⟩ | ⟨rfl,rfl⟩
  · exact absurd hx (by unfold hand; decide)
  · refine .inr (Nat.lt_succ_of_le ((before ..).mpr fun z p => ?_))
    change z ≤ 1
    induction p with
    | here => decide
    | step _ e ih =>
      simp only [tray, List.mem_cons, Prod.mk.injEq, List.not_mem_nil, or_false] at e
      omega

-- The case Evidence.lean assumes: the head comes from an implied type. The
-- instance's module names it, so a client that reaches the instance's two
-- declarations reaches the head's home, without importing it itself.
theorem impliedHead {g : Graph} {client c t h a : Nat} (d : Demand g client c t)
    (i : Candidate g c t h) (named : Path g h a) : Path g client a :=
  trans (provider d i) named

theorem impliedPremise {g : Graph} {client c t h k a : Nat} (d : Demand g client c t)
    (i : Candidate g c t h) (constraint : Path g h k) (named : Path g h a) :
    Demand g client k a :=
  .premise d i constraint (impliedHead d i named)
end Split
end ConstraintStudy
