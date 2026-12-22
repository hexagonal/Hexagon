import Foundations.Twice
namespace Bounds
open FixedSource Visible Shape Twice

-- Any ordinary one-scheme instance set is closed under this operation.
-- It works even when a hole stands for a complete function type.
def mix : Shape → Shape → Shape → Shape
  | app a b, app c d, app e f => app (mix a c e) (mix b d f)
  | a,b,c => if a = c then b else a

theorem mixAct (α β γ : Sub) (p : Shape) :
    act (fun i => mix (α i) (β i) (γ i)) p =
    mix (act α p) (act β p) (act γ p) := by
  induction p with
  | hole => rfl
  | atom => simp [act,mix]
  | app a b ha hb => simp only [act,ha,hb]; rfl

theorem closure {p a b c : Shape} (x : scheme p a) (y : scheme p b) (z : scheme p c) :
    scheme p (mix a b c) := by
  obtain ⟨α,rfl⟩ := x
  obtain ⟨β,rfl⟩ := y
  obtain ⟨γ,rfl⟩ := z
  exact ⟨_,mixAct α β γ p⟩

-- No ordinary type scheme can include the three valid types and also
-- exclude the type that would have to feed an Int back into a Nat slot.
theorem impossible (p : Shape)
    (x : scheme p (signature N N N)) (y : scheme p (signature I I I))
    (z : scheme p (signature I N I)) : scheme p (signature N I N) := by
  exact closure x y z

def eitherSource (t : Shape) :=
    denotes widen [] edges face t ∨ ∃ d r, denotes widen (header d r) edges face t

theorem badDirection : ¬ eitherSource (signature N I N) := by
  rintro (h | ⟨d,r,h⟩)
  · simp [unannotated,signature,N,I,arrow,pair] at h
  · obtain ⟨w,e⟩ := (annotated d r _).mp h
    have hd : d = 0 := by simp [signature,pair,arrow,N,I] at e; grind
    have hr : r = 1 := by simp [signature,pair,arrow,N,I] at e; grind
    subst d; subst r
    change false = true at w; contradiction

theorem noOrdinaryScheme : ¬ ∃ p, ∀ t, eitherSource t ↔ scheme p t := by
  rintro ⟨p,h⟩
  apply badDirection
  apply (h _).mpr
  exact impossible p ((h _).mp (.inl ((unannotated _).mpr ⟨N,rfl⟩)))
    ((h _).mp (.inl ((unannotated _).mpr ⟨I,rfl⟩)))
    ((h _).mp (.inr ⟨1,0,witness.1⟩))

-- No loss from replacing a fully determined view by an explicit
-- converter with that exact signature. Open endpoints still unify.
open scoped Classical
noncomputable def explicit (w : Relation) (facts : Equations) : Equations → Equations
  | [] => []
  | (s,t)::es =>
    (if h : ∃ ij : Nat × Nat, forced facts s ij.1 ∧ forced facts t ij.2 ∧ w ij.1 ij.2 = true
     then [(s,atom h.choose.1),(t,atom h.choose.2)] else [(s,t)]) ++ explicit w facts es

theorem adapter (w : Relation) (facts es : Equations) (ρ : Sub) (ok : solves ρ facts) :
    fits w facts ρ es ↔ solves ρ (explicit w facts es) := by
  induction es with
  | nil => rfl
  | cons e es ih =>
    obtain ⟨s,t⟩ := e
    rw [fits,explicit,appendEq,ih]
    apply and_congr_left
    intro _
    split
    · rename_i h
      obtain ⟨hs,ht,hw⟩ := h.choose_spec
      have yes : permitted w facts s t := ⟨_,_,hs,ht,hw⟩
      simp only [yes,or_true,solves,hs ρ ok,ht ρ ok,act,and_self]
    · rename_i h
      have no : ¬permitted w facts s t := by
        rintro ⟨i,j,a,b,c⟩; exact h ⟨(i,j),a,b,c⟩
      simp [no,solves]

theorem exposed (w : Relation) (facts es : Equations) (face t : Shape) :
    denotes w facts es face t ↔
    ∃ ρ, solves ρ (facts ++ explicit w facts es) ∧ act ρ face = t := by
  apply exists_congr
  intro ρ
  rw [legal,appendEq]
  exact and_congr_left (fun _ => and_congr_right (adapter w facts es ρ))
end Bounds
