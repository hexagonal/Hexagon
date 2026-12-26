import Foundations.Selection.Policy
import Foundations.Eligibility.Facts
namespace Project
open Visible Shape Authority Authority.Append AppendModel AppendModel.Net AppendModel.Instances

-- Any resolved structural path can be represented as a stack of
-- one-hole contexts. Surrounding slots may share variables with the focus.
-- Keys/positions are already resolved. Nominal fields use the instantiated
-- field type template after selection, not a structural view of the receiver.
inductive Path
 | here
 | slot (before after : Types) (child : Path)

def fill : Path → Shape → Shape
  | .here, t => t
  | .slot xs ys p, t => pack (xs ++ fill p t :: ys)

def follow : Path → Shape → Option Shape
  | .here,t => some t
  | .slot xs _ p,t => (nth t xs.length).bind (follow p)
where
  nth (t : Shape) (n : Nat) : Option Shape :=
    match t,n with
    | .app a _, 0 => some a
    | .app _ b, k+1 => nth b k
    | _,_ => none

theorem focus (xs ys : Types) (x : Shape) (s : Sub) :
    follow.nth (act s (pack (xs ++ x :: ys))) xs.length = some (act s x) := by
  induction xs with
  | nil => rfl
  | cons a xs ih => exact ih

theorem commute (p : Path) (x : Shape) (s : Sub) :
    follow p (act s (fill p x)) = some (act s x) := by
  induction p with
  | here => rfl
  | slot xs ys p ih => simp [fill,follow,focus,ih]

theorem shared (p : Path) (x : Shape) {s u : Sub}
    (h : act s (fill p x) = act u (fill p x)) : act s x = act u x := by
  exact Option.some.inj ((commute p x s).symm.trans
    ((congrArg (follow p) h).trans (commute p x u)))

-- For an already resolved type, an instance can choose its free variables
-- except those protected by the owner's (normalised) shared roots.
def instanceOf (frozen : List Nat) (base : Sub) (ty target : Shape) :=
  ∃ inst : Sub, (∀ i ∈ fv ty, i ∈ frozen → inst i = base i) ∧ act inst ty = target

theorem patch (fixed : List Nat) (base : Sub) (ty target : Shape) :
    instanceOf fixed base ty target ↔
    ∃ inst : Sub, (∀ i ∈ fixed, inst i = base i) ∧ act inst ty = target := by
  constructor
  · rintro ⟨u,h,e⟩
    refine ⟨fun i => if i ∈ fv ty then u i else base i,?_,?_⟩
    · intro i m
      by_cases hi : i ∈ fv ty
      · simp [hi,h i hi m]
      · simp [hi]
    · rw [←e]
      exact Facts.agree ty (by intro i hi; simp [hi])
  · rintro ⟨u,h,e⟩
    exact ⟨u,fun i _ => h i,e⟩

-- Principal projection for any source equations and append jobs after
-- discharge. Keep one original solution. An instance of the selected
-- scheme extends to an entire valid receiver instance, and conversely.
theorem principal (p : Principal ps js σ) (b : model ps js base)
    (fixed : Types) (x target : Shape) :
    (∃ ρ, model ps js ρ ∧ same fixed ρ base ∧ act ρ x = target) ↔
    instanceOf (support (Sharing.normal σ fixed)) base (act σ x) target := by
  rw [patch]
  constructor
  · rintro ⟨ρ,h,k,e⟩
    obtain ⟨u,a,rfl⟩ := (one p b fixed ρ).mpr ⟨h,k⟩
    exact ⟨u,a,by rw [←comp,e]⟩
  · rintro ⟨u,h,e⟩
    have a := (one p b fixed (act u ∘ σ)).mp ⟨u,h,rfl⟩
    exact ⟨_,a.1,a.2,by rw [comp,e]⟩

theorem allSlots (p : Principal ps js σ) (b : model ps js base)
    (fixed : Types) (path : Path) (x : Shape) (requests : ι → Shape) :
    (∀ i, ∃ ρ, model ps js ρ ∧ same fixed ρ base ∧
      follow path (act ρ (fill path x)) = some (requests i)) ↔
    ∀ i, instanceOf (support (Sharing.normal σ fixed)) base (act σ x) (requests i) := by
  simp only [commute,Option.some.injEq,←principal p b fixed x]

theorem solveThenSelect (ok : Net.solved ps js = true) :
    ∃ σ, Principal ps js σ ∧ ∀ base, model ps js base →
      ∀ fixed x target,
      ((∃ ρ, model ps js ρ ∧ same fixed ρ base ∧ act ρ x = target) ↔
        instanceOf (support (Sharing.normal σ fixed)) base (act σ x) target) := by
  rw [Net.solved,decision] at ok
  obtain ⟨σ,p⟩ := existsPrincipal ok
  exact ⟨σ,p,fun _ b => principal p b⟩
end Project
