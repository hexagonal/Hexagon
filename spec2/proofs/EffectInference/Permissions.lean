import Contracts.Owners
namespace Dep.Boundary
variable {n : Nat}

-- The graph, callback identities and the facts not determined
-- by marks have been established. The unknowns are independent permissions
-- on this definition's callback parameters, never recursive outputs.
structure Request (n : Nat) where
  row : Code n
  mark : Bool

def validCaps (lo hi : Env n) (rs : List (Request n)) (x : Env n) :=
  Slots.le lo x ∧ Slots.le x hi ∧ ∀ r ∈ rs, r.row.run x = r.mark

-- Start with each bit allowed by the header. A silent demand excludes
-- every column that could contribute that bit to the invocation.
def greatest (hi : Env n) (rs : List (Request n)) : Env n :=
  fun i => hi i && rs.all fun r => r.mark || !r.row.run (single i)

theorem contains {lo hi x : Env n} {rs : List (Request n)} (h : validCaps lo hi rs x) :
    Slots.le x (greatest hi rs) := by
  intro i a
  simp only [greatest,Bool.and_eq_true,List.all_eq_true,Bool.or_eq_true,Bool.not_eq_true']
  refine ⟨h.2.1 i a,?_⟩
  intro r m
  have p : Slots.le (single i) x := by intro j e; simp [single] at e; subst j; exact a
  have u := monotone _ (codeAdd r.row) _ _ p
  have e := h.2.2 r m
  grind

theorem resolves {lo hi x : Env n} {rs : List (Request n)} (h : validCaps lo hi rs x) :
    validCaps lo hi rs (greatest hi rs) := by
  have max := contains h
  refine ⟨fun i e => max i (h.1 i e),fun i v => (Bool.and_eq_true _ _).mp v |>.1,?_⟩
  intro r m
  have eq := h.2.2 r m
  cases b : r.mark
  · apply Bool.eq_false_iff.mpr
    intro yes
    rcases (Owner.probes _ _).mp yes with z|⟨i,on,s⟩
    · have p := monotone _ (codeAdd r.row) zero x (by simp [zero]) z
      grind
    · have c := List.all_eq_true.mp ((Bool.and_eq_true _ _).mp on).2 r m
      simp [b,s] at c
  · exact monotone _ (codeAdd r.row) _ _ max (eq.trans b)

def solve (lo hi : Env n) (rs : List (Request n)) : Option (Env n) :=
  let best := greatest hi rs
  if ((List.finRange n).all fun i => !lo i || best i) &&
      (rs.all fun r => r.row.run best == r.mark) then some best else none

theorem decision (lo hi : Env n) (rs : List (Request n)) :
    solve lo hi rs = some (greatest hi rs) ↔ ∃ x, validCaps lo hi rs x := by
  simp only [solve,Bool.and_eq_true,List.all_eq_true,List.mem_finRange,forall_const,
    Bool.or_eq_true,Bool.not_eq_true',beq_iff_eq]
  split
  · rename_i cond
    refine ⟨fun _ => ⟨greatest hi rs,?_,?_,cond.2⟩,fun _ => rfl⟩
    · intro i x; have := cond.1 i; grind
    · exact fun i a => (Bool.and_eq_true _ _).mp a |>.1
  · rename_i fail
    refine ⟨by simp,?_⟩
    rintro ⟨x,h⟩
    have best := resolves h
    exact False.elim (fail ⟨fun i => by have := best.1 i; grind,best.2.2⟩)

theorem permutation (hi : Env n) (a b : List (Request n)) (h : ∀ r, r ∈ a ↔ r ∈ b) :
    greatest hi a = greatest hi b := by
  funext i
  apply Bool.eq_iff_iff.mpr
  simp [greatest,h]

def eitherReq : Request 2 := ⟨encode anyOn,true⟩
def quietFirst : Request 2 := ⟨encode first,false⟩
def quietSecond : Request 2 := ⟨encode second,false⟩
theorem examplesCaps :
    solve zero allOn [eitherReq] = some allOn ∧
    solve zero allOn [quietFirst,eitherReq] = some (single 1) ∧
    solve zero allOn [eitherReq,quietFirst] = some (single 1) ∧
    solve zero allOn [quietFirst,quietSecond,eitherReq] = none ∧
    solve allOn allOn [quietFirst] = none := by
  have e : ∀ a b : Env 2, a 0 = b 0 → a 1 = b 1 → a = b := by
    intro a b h j; funext i; match i with | 0 => exact h | 1 => exact j
  exact ⟨congrArg some (e (greatest allOn [eitherReq]) allOn rfl rfl),
    congrArg some (e (greatest allOn [quietFirst,eitherReq]) (single 1) rfl rfl),
    congrArg some (e (greatest allOn [eitherReq,quietFirst]) (single 1) rfl rfl),rfl,rfl⟩

-- Comparing ceilings at the maximum is not universal substitution.
theorem notPointwise :
    first allOn = second allOn ∧ ¬ Below first second := by
  exact ⟨rfl,fun h => Bool.false_ne_true (h (single 0) rfl)⟩

-- A pointwise contract is stronger than a comparison at the maximum.
-- Every counterexample has a zero or singleton counterexample. Forbid
-- precisely those probes. The resulting row is checked for silence.
def violations (a b : Code n) : Code n :=
  ⟨a.run zero && !b.run zero,fun i => a.run (single i) && !b.run (single i)⟩
def requirement (a b : Code n) : Request n := ⟨violations a b,false⟩

theorem universal (a b : Code n) (c : Env n) :
    (violations a b).run c = false ↔
    ∀ x, Slots.le x c → a.run x → b.run x := by
  have conv := Owner.fitsByProbe (Review.Port.mk c a) (Review.Port.mk c b)
  simp only [Review.under,Slots.fitsAs,Review.Port.view] at conv
  have l : Slots.le c c := fun _ => id
  have r : ∀ i, c i → c i := fun _ => id
  rw [and_iff_right l,and_iff_right r] at conv
  rw [conv]
  simp [violations,Code.run] <;> grind

theorem combined (lo hi : Env n) (rs : List (Request n)) (a b : Code n) :
    solve lo hi (requirement a b :: rs) =
      some (greatest hi (requirement a b :: rs)) ↔
    ∃ x, validCaps lo hi rs x ∧ ∀ y, Slots.le y x → a.run y → b.run y := by
  rw [decision]
  apply exists_congr
  intro x
  simp only [validCaps,List.forall_mem_cons,requirement,universal]
  grind

theorem ceilingExample :
    solve zero allOn [requirement (encode first) (encode second)] = some (single 1) ∧
    solve allOn allOn [requirement (encode first) (encode second)] = none := by
  constructor
  · let c := greatest allOn [requirement (encode first) (encode second)]
    have h : c = single 1 := by
      funext i; match i with | 0 => rfl | 1 => rfl
    exact congrArg some h
  · rfl
end Dep.Boundary
